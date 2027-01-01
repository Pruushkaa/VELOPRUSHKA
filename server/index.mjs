import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachWebSocketServer } from './ws.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const SNAPSHOTS_DIR = path.join(DATA_DIR, 'snapshots');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const RESET_TOKENS_FILE = path.join(DATA_DIR, 'reset_tokens.json');
const FRIENDSHIPS_FILE = path.join(DATA_DIR, 'friendships.json');
const POSTS_FILE = path.join(DATA_DIR, 'posts.json');
const MESSAGES_FILE = path.join(DATA_DIR, 'messages.json');
const SECRET_FILE = path.join(DATA_DIR, '.jwt_secret');
const INVITE_CODE = (process.env.INVITE_CODE || '').trim();
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';
const PUBLIC_APP_URL = (process.env.PUBLIC_APP_URL || 'https://velo.kdnfx.space').replace(/\/+$/, '');
const MAX_BODY_BYTES = Number(process.env.MAX_BODY_BYTES || 20 * 1024 * 1024); // 20 MB
const MAX_AVATAR_BYTES = 1.5 * 1024 * 1024; // 1.5 MB decoded
const MAX_POST_PHOTO_BYTES = 3.5 * 1024 * 1024; // 3.5 MB decoded
const MAX_PHOTOS_PER_POST = 6;
const LIVE_TTL_MS = 10 * 60 * 1000; // 10 min inactivity timeout
const LIVE_TRAIL_MAX = 80;
const ACCESS_TTL_SECONDS = 15 * 60; // 15 minutes
const REFRESH_TTL_REMEMBER_SECONDS = 30 * 24 * 60 * 60; // 30 days
const REFRESH_TTL_SESSION_SECONDS = 24 * 60 * 60; // 24 hours
const RESET_TTL_MS = 30 * 60 * 1000; // 30 minutes
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const LOGIN_RE = /^[^\s]{2,64}$/;
const NICKNAME_RE = /^[a-zA-Z0-9_.-]{2,32}$/;

fs.mkdirSync(SNAPSHOTS_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

function loadOrCreateSecret() {
  if (process.env.TOKEN_SECRET && process.env.TOKEN_SECRET.length >= 16) {
    return process.env.TOKEN_SECRET;
  }
  if (fs.existsSync(SECRET_FILE)) {
    return fs.readFileSync(SECRET_FILE, 'utf8').trim();
  }
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_FILE, secret, { mode: 0o600 });
  return secret;
}

const TOKEN_SECRET = loadOrCreateSecret();

// In-memory rate limiter for auth routes (per IP)
const rateBuckets = new Map();
function checkRateLimit(bucket, ip, limit = 20, windowMs = 15 * 60 * 1000) {
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}

// Atomic JSON helpers
function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function loadUsers() {
  const data = readJsonSafe(USERS_FILE, { users: [] });
  return Array.isArray(data.users) ? data.users : [];
}

function saveUsers(users) {
  writeJsonAtomic(USERS_FILE, { users });
}

function loadResetTokens() {
  const data = readJsonSafe(RESET_TOKENS_FILE, { tokens: [] });
  const now = Date.now();
  return (Array.isArray(data.tokens) ? data.tokens : []).filter(
    (t) => t && !t.used && t.expiresAt > now
  );
}

function saveResetTokens(tokens) {
  writeJsonAtomic(RESET_TOKENS_FILE, { tokens });
}

function loadFriendships() {
  const data = readJsonSafe(FRIENDSHIPS_FILE, { requests: [] });
  return Array.isArray(data.requests) ? data.requests : [];
}

function saveFriendships(requests) {
  writeJsonAtomic(FRIENDSHIPS_FILE, { requests });
}

function loadPosts() {
  const data = readJsonSafe(POSTS_FILE, { posts: [] });
  return Array.isArray(data.posts) ? data.posts : [];
}

function savePosts(posts) {
  writeJsonAtomic(POSTS_FILE, { posts });
}

function loadMessagesStore() {
  const data = readJsonSafe(MESSAGES_FILE, { conversations: [], messages: [] });
  return {
    conversations: Array.isArray(data.conversations) ? data.conversations : [],
    messages: Array.isArray(data.messages) ? data.messages : [],
  };
}

function saveMessagesStore(store) {
  writeJsonAtomic(MESSAGES_FILE, store);
}

// ============================================================================
// Realtime state: online presence & active live GPS broadcasts (in-memory)
// ============================================================================
const onlineSockets = new Map(); // userId -> Set<wsClient>
const liveLocations = new Map(); // userId -> { lat, lon, speedKmh, updatedAt, trail }

function isUserOnline(userId) {
  const set = onlineSockets.get(userId);
  return Boolean(set && set.size > 0);
}

function isUserLive(userId) {
  const entry = liveLocations.get(userId);
  if (!entry) return false;
  if (Date.now() - entry.updatedAtMs > LIVE_TTL_MS) {
    liveLocations.delete(userId);
    return false;
  }
  return true;
}

function emitToUser(userId, payload) {
  const set = onlineSockets.get(userId);
  if (!set || set.size === 0) return;
  const serialized = JSON.stringify(payload);
  for (const client of set) {
    if (client.isOpen()) client.send(serialized);
  }
}

function emitToFriends(userId, payload) {
  const requests = loadFriendships();
  const friendIds = getAcceptedFriendIds(userId, requests);
  for (const fId of friendIds) {
    emitToUser(fId, payload);
  }
}

function buildLiveFriendPayload(user, entry) {
  return {
    userId: user.id,
    displayName: user.displayName || user.username || (user.email ? user.email.split('@')[0] : 'Rider'),
    nickname: user.nickname || null,
    avatarUrl: user.avatarUrl || null,
    bikeModel: user.bikeModel || user.summary?.bikeName || null,
    lat: entry.lat,
    lon: entry.lon,
    speedKmh: entry.speedKmh,
    updatedAt: entry.updatedAt,
    trail: entry.trail,
  };
}

function updateLiveLocationForUser(user, { lat, lon, speedKmh }) {
  const numLat = Number(lat);
  const numLon = Number(lon);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLon)) return null;
  if (numLat < -90 || numLat > 90 || numLon < -180 || numLon > 180) return null;
  const speed = Number.isFinite(Number(speedKmh)) && Number(speedKmh) >= 0
    ? Math.round(Number(speedKmh) * 10) / 10
    : 0;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const prev = liveLocations.get(user.id);
  const trail = prev && nowMs - prev.updatedAtMs <= LIVE_TTL_MS ? [...prev.trail] : [];
  const lastPt = trail[trail.length - 1];
  if (
    !lastPt ||
    Math.abs(lastPt.lat - numLat) > 0.00004 ||
    Math.abs(lastPt.lon - numLon) > 0.00004
  ) {
    trail.push({ lat: numLat, lon: numLon, t: nowIso });
    if (trail.length > LIVE_TRAIL_MAX) trail.splice(0, trail.length - LIVE_TRAIL_MAX);
  }
  const entry = { lat: numLat, lon: numLon, speedKmh: speed, updatedAt: nowIso, updatedAtMs: nowMs, trail };
  liveLocations.set(user.id, entry);
  const payload = buildLiveFriendPayload(user, entry);
  emitToFriends(user.id, { type: 'live:update', friend: payload });
  return payload;
}

function stopLiveLocationForUser(userId) {
  if (!liveLocations.has(userId)) return;
  liveLocations.delete(userId);
  emitToFriends(userId, { type: 'live:stop', userId });
}

function serializeChatMessage(msg) {
  return {
    id: msg.id,
    clientId: msg.clientId || undefined,
    conversationId: msg.conversationId,
    senderId: msg.senderId,
    text: msg.text || '',
    photoUrl: msg.photoUrl || null,
    createdAt: msg.createdAt,
    readBy: Array.isArray(msg.readBy) ? msg.readBy : [msg.senderId],
  };
}

function generateInviteCode(users) {
  const existing = new Set(users.map((u) => u.inviteCode).filter(Boolean));
  for (let i = 0; i < 10; i++) {
    const code = crypto.randomBytes(5).toString('base64url').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8);
    if (code.length >= 6 && !existing.has(code)) return code;
  }
  return crypto.randomBytes(6).toString('hex');
}

function ensureUserInviteCode(user, users) {
  if (!user.inviteCode) {
    user.inviteCode = generateInviteCode(users);
    return true;
  }
  return false;
}

const IMAGE_MIME_EXT = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
};

const EXT_CONTENT_TYPE = {
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};

function saveImageDataUrl(dataUrl, maxBytes, prefix = 'img') {
  if (typeof dataUrl !== 'string') {
    throw Object.assign(new Error('Некорректный формат изображения.'), { status: 400 });
  }
  const match = dataUrl.match(/^data:(image\/(?:webp|jpeg|jpg|png));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    throw Object.assign(new Error('Поддерживаются только изображения WebP, JPEG или PNG.'), { status: 400 });
  }
  const mime = match[1].toLowerCase();
  const ext = IMAGE_MIME_EXT[mime];
  if (!ext) {
    throw Object.assign(new Error('Неподдерживаемый формат изображения.'), { status: 400 });
  }
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buffer.length) {
    throw Object.assign(new Error('Пустое изображение.'), { status: 400 });
  }
  if (buffer.length > maxBytes) {
    const limitMb = (maxBytes / (1024 * 1024)).toFixed(1);
    throw Object.assign(new Error(`Изображение слишком большое (макс. ${limitMb} МБ).`), { status: 413 });
  }
  const filename = `${prefix}-${crypto.randomUUID()}.${ext}`;
  const filePath = path.join(UPLOADS_DIR, filename);
  fs.writeFileSync(filePath, buffer);
  return `/api/media/${filename}`;
}

function deleteMediaFile(mediaUrl) {
  if (typeof mediaUrl !== 'string' || !mediaUrl.startsWith('/api/media/')) return;
  const filename = path.basename(mediaUrl);
  if (!filename || filename === '.' || filename === '..') return;
  const fullPath = path.join(UPLOADS_DIR, filename);
  try {
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch {
    // ignore cleanup errors
  }
}

function getAcceptedFriendIds(userId, requests) {
  const ids = new Set();
  for (const r of requests) {
    if (r.status === 'accepted') {
      if (r.fromUserId === userId) ids.add(r.toUserId);
      else if (r.toUserId === userId) ids.add(r.fromUserId);
    }
  }
  return ids;
}

function getRelationship(viewerId, targetId, requests) {
  if (!viewerId) return { status: 'none', requestId: null };
  if (viewerId === targetId) return { status: 'self', requestId: null };
  const match = requests.find(
    (r) =>
      r.status !== 'declined' &&
      ((r.fromUserId === viewerId && r.toUserId === targetId) ||
        (r.fromUserId === targetId && r.toUserId === viewerId))
  );
  if (!match) return { status: 'none', requestId: null };
  if (match.status === 'accepted') return { status: 'friends', requestId: match.id };
  if (match.fromUserId === viewerId) return { status: 'outgoing', requestId: match.id };
  return { status: 'incoming', requestId: match.id };
}

function buildAuthorCard(user) {
  if (!user) {
    return {
      id: 'deleted',
      displayName: 'Пользователь',
      nickname: null,
      avatarUrl: null,
      bikeModel: null,
      isOnline: false,
      lastSeenAt: null,
    };
  }
  return {
    id: user.id,
    displayName: user.displayName || user.username || (user.email ? user.email.split('@')[0] : 'Rider'),
    nickname: user.nickname || null,
    avatarUrl: user.avatarUrl || null,
    bikeModel: user.bikeModel || user.summary?.bikeName || null,
    isOnline: isUserOnline(user.id),
    lastSeenAt: user.lastSeenAt || null,
  };
}

function buildProfileCard(user, viewerId, requests, posts) {
  const friendsCount = getAcceptedFriendIds(user.id, requests).size;
  const postsCount = posts.filter((p) => p.authorId === user.id).length;
  const relationship = getRelationship(viewerId, user.id, requests);
  const canSeeLive = viewerId === user.id || relationship.status === 'friends';
  return {
    id: user.id,
    displayName: user.displayName || user.username || (user.email ? user.email.split('@')[0] : 'Rider'),
    nickname: user.nickname || null,
    bio: user.bio || '',
    bikeModel: user.bikeModel || user.summary?.bikeName || null,
    avatarUrl: user.avatarUrl || null,
    inviteCode: viewerId === user.id ? user.inviteCode || null : undefined,
    totalKm: user.summary?.totalKm || 0,
    ridesCount: user.summary?.ridesCount || 0,
    friendsCount,
    postsCount,
    lastSyncedAt: user.lastSyncedAt || null,
    isOnline: isUserOnline(user.id),
    lastSeenAt: user.lastSeenAt || null,
    isLive: canSeeLive ? isUserLive(user.id) : false,
    relationship: relationship.status,
    requestId: relationship.requestId,
  };
}

function serializePost(post, users, viewerId) {
  const author = users.find((u) => u.id === post.authorId);
  const likes = Array.isArray(post.likes) ? post.likes : [];
  const comments = (Array.isArray(post.comments) ? post.comments : []).map((c) => {
    const commentAuthor = users.find((u) => u.id === c.authorId);
    return {
      id: c.id,
      authorId: c.authorId,
      author: buildAuthorCard(commentAuthor),
      text: c.text,
      createdAt: c.createdAt,
      canDelete: viewerId === c.authorId || viewerId === post.authorId,
    };
  });
  return {
    id: post.id,
    clientId: post.clientId || undefined,
    authorId: post.authorId,
    author: buildAuthorCard(author),
    text: post.text || '',
    photos: Array.isArray(post.photos) ? post.photos : [],
    rideCard: post.rideCard || null,
    likesCount: likes.length,
    likedByMe: Boolean(viewerId && likes.includes(viewerId)),
    commentsCount: comments.length,
    comments,
    canEdit: viewerId === post.authorId,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt || post.createdAt,
  };
}

function optionalAuth(req) {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return null;
  const payload = verifyJwt(auth.slice(7).trim());
  if (!payload || (payload.typ && payload.typ !== 'access')) return null;
  const users = loadUsers();
  const user = users.find((u) => u.id === payload.sub);
  if (!user || (user.tokenVersion || 1) !== (payload.ver || 1)) return null;
  return { user, users };
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const str = String(stored || '');
  const parts = str.startsWith('scrypt:') ? str.slice(7).split(':') : str.split(':');
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

function base64UrlDecode(input) {
  const padded = input.replaceAll('-', '+').replaceAll('_', '/');
  return Buffer.from(padded, 'base64').toString('utf8');
}

function signJwt(payload, ttlSeconds) {
  const full = {
    ...payload,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = base64UrlEncode(JSON.stringify(full));
  const sig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
  return `${headerB64}.${payloadB64}.${sig}`;
}

function verifyJwt(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

  const sigBuf = Buffer.from(sigB64);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const payload = JSON.parse(base64UrlDecode(payloadB64));
    if (!payload.sub || !payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function issueTokenPair(user, remember = true) {
  const version = user.tokenVersion || 1;
  const refreshTtl = remember ? REFRESH_TTL_REMEMBER_SECONDS : REFRESH_TTL_SESSION_SECONDS;
  const jti = crypto.randomUUID();
  const accessToken = signJwt(
    { sub: user.id, email: user.email, typ: 'access', ver: version },
    ACCESS_TTL_SECONDS
  );
  const refreshToken = signJwt(
    { sub: user.id, typ: 'refresh', ver: version, jti, rem: Boolean(remember) },
    refreshTtl
  );
  const hashes = Array.isArray(user.refreshTokenHashes) ? user.refreshTokenHashes : [];
  hashes.push({ jti, hash: sha256Hex(refreshToken), exp: Math.floor(Date.now() / 1000) + refreshTtl });
  user.refreshTokenHashes = hashes
    .filter((h) => h && h.exp > Math.floor(Date.now() / 1000))
    .slice(-10);

  return {
    accessToken,
    refreshToken,
    expiresIn: ACCESS_TTL_SECONDS,
    remember: Boolean(remember),
  };
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email || user.username || '',
    displayName: user.displayName || user.username || (user.email ? user.email.split('@')[0] : 'Rider'),
    nickname: user.nickname || null,
    bio: user.bio || '',
    bikeModel: user.bikeModel || user.summary?.bikeName || null,
    avatarUrl: user.avatarUrl || null,
    inviteCode: user.inviteCode || null,
    createdAt: user.createdAt,
    lastSyncedAt: user.lastSyncedAt || null,
    dataSizeBytes: user.dataSizeBytes || 0,
    hasCloudData: fs.existsSync(snapshotPath(user.id)),
  };
}

function snapshotPath(userId) {
  const safeId = path.basename(userId);
  return path.join(SNAPSHOTS_DIR, `${safeId}.json`);
}

function computeSummary(backup) {
  if (!backup || typeof backup !== 'object') {
    return { totalKm: 0, ridesCount: 0, bikeName: null };
  }
  const bikes = Array.isArray(backup.bikes) ? backup.bikes : [];
  const rides = Array.isArray(backup.rides) ? backup.rides : [];
  const totalKm = bikes.reduce((sum, b) => sum + (Number(b?.totalKm) || 0), 0);
  const settings = Array.isArray(backup.settings) ? backup.settings[0] : null;
  const activeBike =
    bikes.find((b) => b?.id === settings?.activeBikeId) || bikes[0] || null;
  return {
    totalKm: Math.round(totalKm * 10) / 10,
    ridesCount: rides.length,
    bikeName: activeBike?.name ? String(activeBike.name).slice(0, 60) : null,
  };
}

const ALLOWED_CAPACITOR_ORIGINS = [
  'https://localhost',
  'capacitor://localhost',
  'ionic://localhost',
  'http://localhost',
  'http://localhost:5173',
];

function setCors(res, req) {
  const reqOrigin = req?.headers?.origin;
  if (CORS_ORIGIN === '*') {
    if (reqOrigin) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    } else if (!res.getHeader('Access-Control-Allow-Origin')) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
  } else {
    const allowed = new Set([
      ...CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
      ...ALLOWED_CAPACITOR_ORIGINS,
    ]);
    if (reqOrigin && allowed.has(reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    } else if (!res.getHeader('Access-Control-Allow-Origin')) {
      res.setHeader('Access-Control-Allow-Origin', ALLOWED_CAPACITOR_ORIGINS[0]);
    }
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Client-Id, X-Idempotency-Key'
  );
  res.setHeader('Access-Control-Max-Age', '86400');
}

function sendJson(res, status, body) {
  if (!res.getHeader('Access-Control-Allow-Origin')) {
    setCors(res);
  }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Размер запроса превышает лимит 20 МБ.'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Некорректный JSON.'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.length > 0) {
    return xff.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

// Auth middleware for protected routes
function requireAuth(req, res) {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) {
    sendJson(res, 401, { error: 'Требуется вход в аккаунт.' });
    return null;
  }
  const token = auth.slice(7).trim();
  const payload = verifyJwt(token);
  if (!payload || (payload.typ && payload.typ !== 'access')) {
    sendJson(res, 401, { error: 'Сессия истекла. Выполните вход снова.', code: 'TOKEN_EXPIRED' });
    return null;
  }
  const users = loadUsers();
  const user = users.find((u) => u.id === payload.sub);
  if (!user || (user.tokenVersion || 1) !== (payload.ver || 1)) {
    sendJson(res, 401, { error: 'Сессия недействительна. Выполните вход снова.' });
    return null;
  }
  return { user, users };
}

function findUserByEmail(users, email) {
  const normalized = String(email || '').trim().toLowerCase();
  return users.find(
    (u) =>
      (u.email || '').toLowerCase() === normalized ||
      (u.username || '').toLowerCase() === normalized
  );
}

const server = http.createServer(async (req, res) => {
  setCors(res, req);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const ip = getClientIp(req);

  try {
    // Health check
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        service: 'veloprushka-friends-server',
        authMode: 'email-jwt-refresh',
        inviteRequired: INVITE_CODE.length > 0,
        usersCount: loadUsers().length,
        time: new Date().toISOString(),
      });
    }

    // Register
    if (req.method === 'POST' && pathname === '/api/auth/register') {
      if (!checkRateLimit('register', ip, 15)) {
        return sendJson(res, 429, { error: 'Слишком много попыток регистрации. Попробуйте позже.' });
      }
      const body = await readBody(req);
      const email = String(body.login || body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const displayName = String(body.displayName || '').trim() || email.split('@')[0] || 'Rider';
      const inviteCode = String(body.inviteCode || '').trim();
      const remember = body.remember !== false;

      if (INVITE_CODE && inviteCode !== INVITE_CODE) {
        return sendJson(res, 403, { error: 'Неверный код приглашения.' });
      }
      if (!LOGIN_RE.test(email)) {
        return sendJson(res, 400, { error: 'Введите логин (от 2 символов, без пробелов).' });
      }
      if (password.length < 8 || password.length > 128) {
        return sendJson(res, 400, { error: 'Пароль должен быть не короче 8 символов.' });
      }
      if (displayName.length > 40) {
        return sendJson(res, 400, { error: 'Имя слишком длинное (макс. 40 символов).' });
      }

      const users = loadUsers();
      if (findUserByEmail(users, email)) {
        return sendJson(res, 409, { error: 'Этот логин уже занят.' });
      }

      const user = {
        id: crypto.randomUUID(),
        email,
        displayName,
        nickname: null,
        bio: '',
        bikeModel: null,
        avatarUrl: null,
        inviteCode: generateInviteCode(users),
        passwordHash: hashPassword(password),
        tokenVersion: 1,
        refreshTokenHashes: [],
        createdAt: new Date().toISOString(),
        lastSyncedAt: null,
        dataSizeBytes: 0,
        summary: { totalKm: 0, ridesCount: 0, bikeName: null },
      };

      const tokens = issueTokenPair(user, remember);
      users.push(user);
      saveUsers(users);

      return sendJson(res, 201, {
        ...tokens,
        token: tokens.accessToken, // backwards compat
        user: publicUser(user),
      });
    }

    // Login
    if (req.method === 'POST' && pathname === '/api/auth/login') {
      if (!checkRateLimit('login', ip, 20)) {
        return sendJson(res, 429, { error: 'Слишком много попыток входа. Попробуйте позже.' });
      }
      const body = await readBody(req);
      const email = String(body.login || body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const remember = body.remember !== false;

      if (!LOGIN_RE.test(email) || !password) {
        return sendJson(res, 400, { error: 'Введите логин и пароль.' });
      }

      const users = loadUsers();
      const user = findUserByEmail(users, email);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        return sendJson(res, 401, { error: 'Неверный логин или пароль.' });
      }

      const tokens = issueTokenPair(user, remember);
      saveUsers(users);

      return sendJson(res, 200, {
        ...tokens,
        token: tokens.accessToken,
        user: publicUser(user),
      });
    }

    // Refresh token rotation
    if (req.method === 'POST' && pathname === '/api/auth/refresh') {
      if (!checkRateLimit('refresh', ip, 120)) {
        return sendJson(res, 429, { error: 'Слишком много запросов обновления сессии.' });
      }
      const body = await readBody(req);
      const refreshToken = String(body.refreshToken || '');
      const payload = verifyJwt(refreshToken);
      if (!payload || payload.typ !== 'refresh' || !payload.jti) {
        return sendJson(res, 401, { error: 'Сессия истекла. Выполните вход снова.' });
      }

      const users = loadUsers();
      const user = users.find((u) => u.id === payload.sub);
      if (!user || (user.tokenVersion || 1) !== (payload.ver || 1)) {
        return sendJson(res, 401, { error: 'Сессия недействительна.' });
      }

      const hashes = Array.isArray(user.refreshTokenHashes) ? user.refreshTokenHashes : [];
      const incomingHash = sha256Hex(refreshToken);
      const matchIdx = hashes.findIndex((h) => h && h.jti === payload.jti && h.hash === incomingHash);
      if (matchIdx === -1) {
        return sendJson(res, 401, { error: 'Refresh-токен отозван или уже использован.' });
      }

      // Rotate out the old refresh token
      hashes.splice(matchIdx, 1);
      user.refreshTokenHashes = hashes;
      const tokens = issueTokenPair(user, Boolean(payload.rem));
      saveUsers(users);

      return sendJson(res, 200, {
        ...tokens,
        token: tokens.accessToken,
        user: publicUser(user),
      });
    }

    // Current user
    if (req.method === 'GET' && pathname === '/api/auth/me') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      if (ensureUserInviteCode(auth.user, auth.users)) {
        saveUsers(auth.users);
      }
      return sendJson(res, 200, { user: publicUser(auth.user) });
    }

    // Change password
    if (req.method === 'POST' && pathname === '/api/auth/password') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      if (!checkRateLimit('password', ip, 10)) {
        return sendJson(res, 429, { error: 'Слишком много попыток смены пароля.' });
      }

      const body = await readBody(req);
      const currentPassword = String(body.currentPassword || '');
      const newPassword = String(body.newPassword || '');
      const remember = body.remember !== false;

      if (!verifyPassword(currentPassword, auth.user.passwordHash)) {
        return sendJson(res, 400, { error: 'Текущий пароль указан неверно.' });
      }
      if (newPassword.length < 8 || newPassword.length > 128) {
        return sendJson(res, 400, { error: 'Новый пароль должен быть не короче 8 символов.' });
      }
      if (currentPassword === newPassword) {
        return sendJson(res, 400, { error: 'Новый пароль должен отличаться от текущего.' });
      }

      auth.user.passwordHash = hashPassword(newPassword);
      auth.user.tokenVersion = (auth.user.tokenVersion || 1) + 1;
      auth.user.refreshTokenHashes = [];
      const tokens = issueTokenPair(auth.user, remember);
      saveUsers(auth.users);

      return sendJson(res, 200, {
        ok: true,
        ...tokens,
        token: tokens.accessToken,
        user: publicUser(auth.user),
      });
    }

    // Forgot password (generates single-use token, logs reset link to server console)
    if (req.method === 'POST' && pathname === '/api/auth/forgot-password') {
      if (!checkRateLimit('forgot', ip, 10)) {
        return sendJson(res, 429, { error: 'Слишком много запросов на сброс пароля.' });
      }
      const body = await readBody(req);
      const email = String(body.login || body.email || '').trim().toLowerCase();
      if (!LOGIN_RE.test(email)) {
        return sendJson(res, 400, { error: 'Введите корректный логин.' });
      }

      const users = loadUsers();
      const user = findUserByEmail(users, email);
      if (user) {
        const rawToken = crypto.randomBytes(24).toString('hex');
        const tokens = loadResetTokens().filter((t) => t.userId !== user.id);
        tokens.push({
          userId: user.id,
          email: user.email,
          tokenHash: sha256Hex(rawToken),
          expiresAt: Date.now() + RESET_TTL_MS,
          used: false,
        });
        saveResetTokens(tokens);

        const resetLink = `${PUBLIC_APP_URL}/?reset_token=${rawToken}`;
        console.log('====================================================');
        console.log(`[PASSWORD RESET] User: ${user.email}`);
        console.log(`[PASSWORD RESET] Token (valid 30 min): ${rawToken}`);
        console.log(`[PASSWORD RESET] Link: ${resetLink}`);
        console.log('====================================================');
      }

      return sendJson(res, 200, {
        ok: true,
        message: 'Если такой логин зарегистрирован, ссылка для сброса создана в логах сервера.',
      });
    }

    // Reset password using single-use token
    if (req.method === 'POST' && pathname === '/api/auth/reset-password') {
      if (!checkRateLimit('reset', ip, 10)) {
        return sendJson(res, 429, { error: 'Слишком много попыток сброса пароля.' });
      }
      const body = await readBody(req);
      const rawToken = String(body.token || '').trim();
      const newPassword = String(body.newPassword || '');

      if (!rawToken) {
        return sendJson(res, 400, { error: 'Введите код/токен сброса из ссылки.' });
      }
      if (newPassword.length < 8 || newPassword.length > 128) {
        return sendJson(res, 400, { error: 'Новый пароль должен быть не короче 8 символов.' });
      }

      const tokenHash = sha256Hex(rawToken);
      const tokens = loadResetTokens();
      const entry = tokens.find((t) => t.tokenHash === tokenHash && !t.used);
      if (!entry) {
        return sendJson(res, 400, { error: 'Токен сброса недействителен или истёк.' });
      }

      const users = loadUsers();
      const user = users.find((u) => u.id === entry.userId);
      if (!user) {
        return sendJson(res, 400, { error: 'Пользователь не найден.' });
      }

      user.passwordHash = hashPassword(newPassword);
      user.tokenVersion = (user.tokenVersion || 1) + 1;
      user.refreshTokenHashes = [];
      saveUsers(users);

      entry.used = true;
      saveResetTokens(tokens.filter((t) => !t.used));

      return sendJson(res, 200, {
        ok: true,
        message: 'Пароль успешно обновлён. Теперь можно войти.',
      });
    }

    // Logout (revokes tokens for this user)
    if (req.method === 'POST' && pathname === '/api/auth/logout') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      auth.user.tokenVersion = (auth.user.tokenVersion || 1) + 1;
      auth.user.refreshTokenHashes = [];
      saveUsers(auth.users);
      return sendJson(res, 200, { ok: true });
    }

    // Download synced snapshot
    if (req.method === 'GET' && pathname === '/api/sync') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const file = snapshotPath(auth.user.id);
      if (!fs.existsSync(file)) {
        return sendJson(res, 404, { error: 'На сервере ещё нет сохранённых данных.' });
      }
      const snapshot = readJsonSafe(file, null);
      if (!snapshot) {
        return sendJson(res, 500, { error: 'Не удалось прочитать снимок данных.' });
      }
      return sendJson(res, 200, {
        updatedAt: auth.user.lastSyncedAt,
        data: snapshot,
      });
    }

    // Upload synced snapshot
    if (req.method === 'PUT' && pathname === '/api/sync') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const body = await readBody(req);
      const data = body && typeof body.data === 'object' ? body.data : body;
      if (!data || typeof data !== 'object' || !Array.isArray(data.bikes)) {
        return sendJson(res, 400, { error: 'Неверный формат данных VELOPRUSHKA.' });
      }

      const serialized = JSON.stringify(data);
      const sizeBytes = Buffer.byteLength(serialized, 'utf8');
      if (sizeBytes > MAX_BODY_BYTES) {
        return sendJson(res, 413, { error: 'Снимок данных превышает лимит сервера (20 МБ).' });
      }

      writeJsonAtomic(snapshotPath(auth.user.id), data);

      const now = new Date().toISOString();
      auth.user.lastSyncedAt = now;
      auth.user.dataSizeBytes = sizeBytes;
      auth.user.summary = computeSummary(data);
      saveUsers(auth.users);

      return sendJson(res, 200, {
        ok: true,
        updatedAt: now,
        dataSizeBytes: sizeBytes,
        user: publicUser(auth.user),
      });
    }

    // Friends summary / leaderboard (legacy & compatibility)
    if (req.method === 'GET' && pathname === '/api/friends') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const friends = auth.users
        .map((u) => ({
          id: u.id,
          displayName: u.displayName || (u.email ? u.email.split('@')[0] : u.username || 'Rider'),
          totalKm: u.summary?.totalKm || 0,
          ridesCount: u.summary?.ridesCount || 0,
          bikeName: u.bikeModel || u.summary?.bikeName || null,
          lastSyncedAt: u.lastSyncedAt || null,
          isMe: u.id === auth.user.id,
        }))
        .sort((a, b) => b.totalKm - a.totalKm);
      return sendJson(res, 200, { friends });
    }

    // =========================================================================
    // SOCIAL MODULE: Media, Profiles, Invites, Friends, Wall/Feed Posts
    // =========================================================================

    // Serve uploaded images (avatars & post photos)
    if (req.method === 'GET' && pathname.startsWith('/api/media/')) {
      const filename = path.basename(pathname.slice('/api/media/'.length));
      if (!filename || filename === '.' || filename === '..') {
        return sendJson(res, 400, { error: 'Некорректное имя файла.' });
      }
      const ext = path.extname(filename).toLowerCase();
      const contentType = EXT_CONTENT_TYPE[ext];
      if (!contentType) {
        return sendJson(res, 400, { error: 'Недопустимый тип файла.' });
      }
      const filePath = path.join(UPLOADS_DIR, filename);
      if (!fs.existsSync(filePath)) {
        return sendJson(res, 404, { error: 'Файл не найден.' });
      }
      setCors(res, req);
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    // Own profile
    if (req.method === 'GET' && pathname === '/api/profile/me') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      if (ensureUserInviteCode(auth.user, auth.users)) {
        saveUsers(auth.users);
      }
      const requests = loadFriendships();
      const posts = loadPosts();
      const profile = buildProfileCard(auth.user, auth.user.id, requests, posts);
      const userPosts = posts
        .filter((p) => p.authorId === auth.user.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((p) => serializePost(p, auth.users, auth.user.id));
      return sendJson(res, 200, { profile, posts: userPosts });
    }

    // Update own profile (verified strictly by auth.user.id)
    if (req.method === 'PUT' && pathname === '/api/profile/me') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const body = await readBody(req);
      const displayName = body.displayName !== undefined ? String(body.displayName).trim() : auth.user.displayName;
      const rawNickname = body.nickname !== undefined ? String(body.nickname).trim().replace(/^@/, '') : (auth.user.nickname || '');
      const bio = body.bio !== undefined ? String(body.bio).trim() : (auth.user.bio || '');
      const bikeModel = body.bikeModel !== undefined ? String(body.bikeModel).trim() : (auth.user.bikeModel || '');

      if (!displayName || displayName.length > 40) {
        return sendJson(res, 400, { error: 'Имя должно быть от 1 до 40 символов.' });
      }
      if (rawNickname) {
        if (!NICKNAME_RE.test(rawNickname)) {
          return sendJson(res, 400, { error: 'Никнейм: 2–32 символа (латиница, цифры, _ . -).' });
        }
        const clash = auth.users.find(
          (u) => u.id !== auth.user.id && (u.nickname || '').toLowerCase() === rawNickname.toLowerCase()
        );
        if (clash) {
          return sendJson(res, 409, { error: 'Этот никнейм уже занят.' });
        }
      }
      if (bio.length > 240) {
        return sendJson(res, 400, { error: 'Био слишком длинное (макс. 240 символов).' });
      }
      if (bikeModel.length > 80) {
        return sendJson(res, 400, { error: 'Название велосипеда слишком длинное (макс. 80 символов).' });
      }

      auth.user.displayName = displayName;
      auth.user.nickname = rawNickname || null;
      auth.user.bio = bio;
      auth.user.bikeModel = bikeModel || null;
      ensureUserInviteCode(auth.user, auth.users);
      saveUsers(auth.users);

      const requests = loadFriendships();
      const posts = loadPosts();
      return sendJson(res, 200, {
        user: publicUser(auth.user),
        profile: buildProfileCard(auth.user, auth.user.id, requests, posts),
      });
    }

    // Upload avatar (WebP/JPEG/PNG dataUrl)
    if (req.method === 'POST' && pathname === '/api/profile/avatar') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const body = await readBody(req);
      if (body.avatarDataUrl === null) {
        if (auth.user.avatarUrl) deleteMediaFile(auth.user.avatarUrl);
        auth.user.avatarUrl = null;
      } else {
        const newUrl = saveImageDataUrl(body.avatarDataUrl, MAX_AVATAR_BYTES, 'avatar');
        if (auth.user.avatarUrl) deleteMediaFile(auth.user.avatarUrl);
        auth.user.avatarUrl = newUrl;
      }
      saveUsers(auth.users);
      const requests = loadFriendships();
      const posts = loadPosts();
      return sendJson(res, 200, {
        avatarUrl: auth.user.avatarUrl,
        user: publicUser(auth.user),
        profile: buildProfileCard(auth.user, auth.user.id, requests, posts),
      });
    }

    // Regenerate personal invite code
    if (req.method === 'POST' && pathname === '/api/invite/regenerate') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      auth.user.inviteCode = generateInviteCode(auth.users);
      saveUsers(auth.users);
      return sendJson(res, 200, {
        inviteCode: auth.user.inviteCode,
        user: publicUser(auth.user),
      });
    }

    // Resolve invite code -> user profile preview (works authed or unauthed)
    if (req.method === 'GET' && pathname.startsWith('/api/invite/')) {
      const code = decodeURIComponent(pathname.slice('/api/invite/'.length)).trim();
      if (!code) return sendJson(res, 400, { error: 'Не указан код приглашения.' });
      const users = loadUsers();
      const target = users.find((u) => (u.inviteCode || '').toLowerCase() === code.toLowerCase());
      if (!target) {
        return sendJson(res, 404, { error: 'Ссылка-приглашение недействительна или устарела.' });
      }
      const viewer = optionalAuth(req);
      const requests = loadFriendships();
      const posts = loadPosts();
      return sendJson(res, 200, {
        profile: buildProfileCard(target, viewer?.user.id || null, requests, posts),
      });
    }

    // Search users by nickname, displayName, or email
    if (req.method === 'GET' && pathname === '/api/users/search') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const q = (url.searchParams.get('q') || '').trim().toLowerCase().replace(/^@/, '');
      if (q.length < 2) {
        return sendJson(res, 200, { users: [] });
      }
      const requests = loadFriendships();
      const posts = loadPosts();
      const matched = auth.users
        .filter((u) => {
          if (u.id === auth.user.id) return false;
          const hay = `${u.displayName || ''} ${u.nickname || ''} ${u.email || ''}`.toLowerCase();
          return hay.includes(q);
        })
        .slice(0, 20)
        .map((u) => buildProfileCard(u, auth.user.id, requests, posts));
      return sendJson(res, 200, { users: matched });
    }

    // View any user's profile + wall posts
    if (req.method === 'GET' && pathname.startsWith('/api/users/')) {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const targetId = decodeURIComponent(pathname.slice('/api/users/'.length)).trim();
      const target = auth.users.find((u) => u.id === targetId);
      if (!target) {
        return sendJson(res, 404, { error: 'Пользователь не найден.' });
      }
      if (target.id === auth.user.id && ensureUserInviteCode(target, auth.users)) {
        saveUsers(auth.users);
      }
      const requests = loadFriendships();
      const posts = loadPosts();
      const profile = buildProfileCard(target, auth.user.id, requests, posts);
      const userPosts = posts
        .filter((p) => p.authorId === target.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((p) => serializePost(p, auth.users, auth.user.id));
      return sendJson(res, 200, { profile, posts: userPosts });
    }

    // Manage friends: friends list, incoming requests, outgoing requests
    if (req.method === 'GET' && pathname === '/api/friends/manage') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const requests = loadFriendships();
      const posts = loadPosts();
      const myId = auth.user.id;

      const friends = [];
      const incoming = [];
      const outgoing = [];

      for (const r of requests) {
        if (r.status === 'declined') continue;
        if (r.status === 'accepted') {
          if (r.fromUserId === myId || r.toUserId === myId) {
            const otherId = r.fromUserId === myId ? r.toUserId : r.fromUserId;
            const other = auth.users.find((u) => u.id === otherId);
            if (other) friends.push(buildProfileCard(other, myId, requests, posts));
          }
        } else if (r.status === 'pending') {
          if (r.toUserId === myId) {
            const other = auth.users.find((u) => u.id === r.fromUserId);
            if (other) incoming.push({ ...buildProfileCard(other, myId, requests, posts), requestedAt: r.createdAt });
          } else if (r.fromUserId === myId) {
            const other = auth.users.find((u) => u.id === r.toUserId);
            if (other) outgoing.push({ ...buildProfileCard(other, myId, requests, posts), requestedAt: r.createdAt });
          }
        }
      }

      return sendJson(res, 200, { friends, incoming, outgoing });
    }

    // Send friend request (by targetUserId or inviteCode)
    if (req.method === 'POST' && pathname === '/api/friends/request') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const body = await readBody(req);
      let target = null;
      if (body.targetUserId) {
        target = auth.users.find((u) => u.id === String(body.targetUserId));
      } else if (body.inviteCode) {
        const code = String(body.inviteCode).trim().toLowerCase();
        target = auth.users.find((u) => (u.inviteCode || '').toLowerCase() === code);
      }
      if (!target) {
        return sendJson(res, 404, { error: 'Пользователь не найден.' });
      }
      if (target.id === auth.user.id) {
        return sendJson(res, 400, { error: 'Нельзя добавить в друзья самого себя.' });
      }

      const requests = loadFriendships();
      const existing = requests.find(
        (r) =>
          r.status !== 'declined' &&
          ((r.fromUserId === auth.user.id && r.toUserId === target.id) ||
            (r.fromUserId === target.id && r.toUserId === auth.user.id))
      );
      const now = new Date().toISOString();
      if (existing) {
        if (existing.status === 'accepted') {
          return sendJson(res, 200, { ok: true, status: 'friends', requestId: existing.id, targetId: target.id, message: 'Вы уже друзья.' });
        }
        if (existing.fromUserId === auth.user.id) {
          return sendJson(res, 200, { ok: true, status: 'outgoing', requestId: existing.id, targetId: target.id, message: 'Заявка уже отправлена.' });
        }
        // Reverse pending request exists -> auto-accept!
        existing.status = 'accepted';
        existing.updatedAt = now;
        saveFriendships(requests);
        return sendJson(res, 200, { ok: true, status: 'friends', requestId: existing.id, targetId: target.id, message: 'Заявка принята — теперь вы друзья!' });
      }

      const newReq = {
        id: crypto.randomUUID(),
        fromUserId: auth.user.id,
        toUserId: target.id,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      requests.push(newReq);
      saveFriendships(requests);
      return sendJson(res, 201, {
        ok: true,
        status: 'outgoing',
        requestId: newReq.id,
        targetId: target.id,
        targetName: target.displayName,
        message: 'Заявка в друзья отправлена!',
      });
    }

    // Accept incoming friend request (strictly toUserId === auth.user.id)
    const acceptMatch = pathname.match(/^\/api\/friends\/requests\/([^/]+)\/accept$/);
    if (req.method === 'POST' && acceptMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const reqId = decodeURIComponent(acceptMatch[1]);
      const requests = loadFriendships();
      const entry = requests.find((r) => r.id === reqId && r.status === 'pending');
      if (!entry) {
        return sendJson(res, 404, { error: 'Заявка не найдена.' });
      }
      if (entry.toUserId !== auth.user.id) {
        return sendJson(res, 403, { error: 'Нет прав для принятия этой заявки.' });
      }
      entry.status = 'accepted';
      entry.updatedAt = new Date().toISOString();
      saveFriendships(requests);
      return sendJson(res, 200, { ok: true, status: 'friends' });
    }

    // Decline incoming or cancel outgoing friend request
    const declineMatch = pathname.match(/^\/api\/friends\/requests\/([^/]+)\/decline$/);
    if (req.method === 'POST' && declineMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const reqId = decodeURIComponent(declineMatch[1]);
      const requests = loadFriendships();
      const idx = requests.findIndex((r) => r.id === reqId && r.status === 'pending');
      if (idx === -1) {
        return sendJson(res, 404, { error: 'Заявка не найдена.' });
      }
      const entry = requests[idx];
      if (entry.toUserId !== auth.user.id && entry.fromUserId !== auth.user.id) {
        return sendJson(res, 403, { error: 'Нет прав для отмены этой заявки.' });
      }
      requests.splice(idx, 1);
      saveFriendships(requests);
      return sendJson(res, 200, { ok: true });
    }

    // Remove friend (either party)
    if (req.method === 'DELETE' && pathname.startsWith('/api/friends/')) {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const targetId = decodeURIComponent(pathname.slice('/api/friends/'.length)).trim();
      const requests = loadFriendships();
      const idx = requests.findIndex(
        (r) =>
          r.status === 'accepted' &&
          ((r.fromUserId === auth.user.id && r.toUserId === targetId) ||
            (r.fromUserId === targetId && r.toUserId === auth.user.id))
      );
      if (idx === -1) {
        return sendJson(res, 404, { error: 'Пользователь не в списке друзей.' });
      }
      requests.splice(idx, 1);
      saveFriendships(requests);
      return sendJson(res, 200, { ok: true });
    }

    // Feed of posts from current user + accepted friends (newest first)
    if (req.method === 'GET' && pathname === '/api/posts/feed') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const requests = loadFriendships();
      const friendIds = getAcceptedFriendIds(auth.user.id, requests);
      friendIds.add(auth.user.id);
      const posts = loadPosts()
        .filter((p) => friendIds.has(p.authorId))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((p) => serializePost(p, auth.users, auth.user.id));
      return sendJson(res, 200, { posts });
    }

    // Wall posts for a specific user (newest first)
    if (req.method === 'GET' && pathname.startsWith('/api/posts/user/')) {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const userId = decodeURIComponent(pathname.slice('/api/posts/user/'.length)).trim();
      const posts = loadPosts()
        .filter((p) => p.authorId === userId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((p) => serializePost(p, auth.users, auth.user.id));
      return sendJson(res, 200, { posts });
    }

    // Create post (with clientId idempotency protection)
    if (req.method === 'POST' && pathname === '/api/posts') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const body = await readBody(req);
      const rawClientId = String(body.clientId || req.headers['x-client-id'] || '').trim();
      const clientId = rawClientId && rawClientId.length <= 120 ? rawClientId : undefined;

      const existingPosts = loadPosts();
      if (clientId) {
        const duplicate = existingPosts.find(
          (p) => p.authorId === auth.user.id && p.clientId === clientId
        );
        if (duplicate) {
          return sendJson(res, 200, { post: serializePost(duplicate, auth.users, auth.user.id) });
        }
      }

      const text = String(body.text || '').trim();
      const rawPhotos = Array.isArray(body.photos) ? body.photos : [];
      if (rawPhotos.length > MAX_PHOTOS_PER_POST) {
        return sendJson(res, 400, { error: `Можно прикрепить не более ${MAX_PHOTOS_PER_POST} фото.` });
      }
      if (!text && rawPhotos.length === 0 && !body.rideCard) {
        return sendJson(res, 400, { error: 'Добавь текст, фото или карточку поездки.' });
      }
      if (text.length > 2000) {
        return sendJson(res, 400, { error: 'Текст поста слишком длинный (макс. 2000 символов).' });
      }

      const savedPhotos = [];
      try {
        for (const photoData of rawPhotos) {
          if (typeof photoData === 'string' && photoData.startsWith('data:image/')) {
            savedPhotos.push(saveImageDataUrl(photoData, MAX_POST_PHOTO_BYTES, 'post'));
          }
        }
      } catch (imgErr) {
        for (const urlToClean of savedPhotos) deleteMediaFile(urlToClean);
        throw imgErr;
      }

      let rideCard = null;
      if (body.rideCard && typeof body.rideCard === 'object') {
        const dist = Number(body.rideCard.distanceKm);
        if (Number.isFinite(dist) && dist > 0) {
          const avg = Number(body.rideCard.avgSpeedKmh);
          rideCard = {
            distanceKm: Math.round(dist * 100) / 100,
            avgSpeedKmh: Number.isFinite(avg) && avg > 0 ? Math.round(avg * 10) / 10 : undefined,
            date: body.rideCard.date ? String(body.rideCard.date).slice(0, 40) : undefined,
            bikeName: body.rideCard.bikeName ? String(body.rideCard.bikeName).slice(0, 80) : undefined,
            condition: ['dry', 'wet', 'mud'].includes(body.rideCard.condition) ? body.rideCard.condition : undefined,
          };
        }
      }

      const now = new Date().toISOString();
      const post = {
        id: crypto.randomUUID(),
        ...(clientId ? { clientId } : {}),
        authorId: auth.user.id,
        text,
        photos: savedPhotos,
        rideCard,
        likes: [],
        comments: [],
        createdAt: now,
        updatedAt: now,
      };
      const posts = loadPosts();
      posts.push(post);
      savePosts(posts);
      return sendJson(res, 201, { post: serializePost(post, auth.users, auth.user.id) });
    }

    // Edit own post
    const postMatch = pathname.match(/^\/api\/posts\/([^/]+)$/);
    if (req.method === 'PUT' && postMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const postId = decodeURIComponent(postMatch[1]);
      const posts = loadPosts();
      const post = posts.find((p) => p.id === postId);
      if (!post) return sendJson(res, 404, { error: 'Пост не найден.' });
      if (post.authorId !== auth.user.id) {
        return sendJson(res, 403, { error: 'Можно редактировать только свои посты.' });
      }
      const body = await readBody(req);
      if (body.text !== undefined) {
        const text = String(body.text).trim();
        if (text.length > 2000) {
          return sendJson(res, 400, { error: 'Текст поста слишком длинный (макс. 2000 символов).' });
        }
        post.text = text;
      }
      if (Array.isArray(body.keepPhotos)) {
        const keepSet = new Set(body.keepPhotos.filter((u) => typeof u === 'string'));
        const removed = (post.photos || []).filter((u) => !keepSet.has(u));
        for (const r of removed) deleteMediaFile(r);
        post.photos = (post.photos || []).filter((u) => keepSet.has(u));
      }
      if (Array.isArray(body.newPhotos) && body.newPhotos.length > 0) {
        const currentLen = (post.photos || []).length;
        if (currentLen + body.newPhotos.length > MAX_PHOTOS_PER_POST) {
          return sendJson(res, 400, { error: `Можно прикрепить не более ${MAX_PHOTOS_PER_POST} фото.` });
        }
        for (const photoData of body.newPhotos) {
          if (typeof photoData === 'string' && photoData.startsWith('data:image/')) {
            post.photos.push(saveImageDataUrl(photoData, MAX_POST_PHOTO_BYTES, 'post'));
          }
        }
      }
      if (body.rideCard === null) {
        post.rideCard = null;
      } else if (body.rideCard && typeof body.rideCard === 'object') {
        const dist = Number(body.rideCard.distanceKm);
        if (Number.isFinite(dist) && dist > 0) {
          const avg = Number(body.rideCard.avgSpeedKmh);
          post.rideCard = {
            distanceKm: Math.round(dist * 100) / 100,
            avgSpeedKmh: Number.isFinite(avg) && avg > 0 ? Math.round(avg * 10) / 10 : undefined,
            date: body.rideCard.date ? String(body.rideCard.date).slice(0, 40) : undefined,
            bikeName: body.rideCard.bikeName ? String(body.rideCard.bikeName).slice(0, 80) : undefined,
            condition: ['dry', 'wet', 'mud'].includes(body.rideCard.condition) ? body.rideCard.condition : undefined,
          };
        }
      }
      post.updatedAt = new Date().toISOString();
      savePosts(posts);
      return sendJson(res, 200, { post: serializePost(post, auth.users, auth.user.id) });
    }

    // Delete own post
    if (req.method === 'DELETE' && postMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const postId = decodeURIComponent(postMatch[1]);
      const posts = loadPosts();
      const idx = posts.findIndex((p) => p.id === postId);
      if (idx === -1) return sendJson(res, 404, { error: 'Пост не найден.' });
      if (posts[idx].authorId !== auth.user.id) {
        return sendJson(res, 403, { error: 'Можно удалять только свои посты.' });
      }
      const removed = posts.splice(idx, 1)[0];
      for (const mediaUrl of removed.photos || []) {
        deleteMediaFile(mediaUrl);
      }
      savePosts(posts);
      return sendJson(res, 200, { ok: true });
    }

    // Toggle like on post
    const likeMatch = pathname.match(/^\/api\/posts\/([^/]+)\/like$/);
    if (req.method === 'POST' && likeMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const postId = decodeURIComponent(likeMatch[1]);
      const posts = loadPosts();
      const post = posts.find((p) => p.id === postId);
      if (!post) return sendJson(res, 404, { error: 'Пост не найден.' });
      if (!Array.isArray(post.likes)) post.likes = [];
      const idx = post.likes.indexOf(auth.user.id);
      if (idx === -1) post.likes.push(auth.user.id);
      else post.likes.splice(idx, 1);
      savePosts(posts);
      return sendJson(res, 200, {
        likesCount: post.likes.length,
        likedByMe: idx === -1,
      });
    }

    // Add comment on post
    const commentsMatch = pathname.match(/^\/api\/posts\/([^/]+)\/comments$/);
    if (req.method === 'POST' && commentsMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const postId = decodeURIComponent(commentsMatch[1]);
      const body = await readBody(req);
      const text = String(body.text || '').trim();
      if (!text) return sendJson(res, 400, { error: 'Комментарий не может быть пустым.' });
      if (text.length > 500) return sendJson(res, 400, { error: 'Комментарий слишком длинный (макс. 500 символов).' });
      const posts = loadPosts();
      const post = posts.find((p) => p.id === postId);
      if (!post) return sendJson(res, 404, { error: 'Пост не найден.' });
      if (!Array.isArray(post.comments)) post.comments = [];
      post.comments.push({
        id: crypto.randomUUID(),
        authorId: auth.user.id,
        text,
        createdAt: new Date().toISOString(),
      });
      savePosts(posts);
      return sendJson(res, 201, { post: serializePost(post, auth.users, auth.user.id) });
    }

    // Delete comment (comment author or post author)
    const commentDelMatch = pathname.match(/^\/api\/posts\/([^/]+)\/comments\/([^/]+)$/);
    if (req.method === 'DELETE' && commentDelMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const postId = decodeURIComponent(commentDelMatch[1]);
      const commentId = decodeURIComponent(commentDelMatch[2]);
      const posts = loadPosts();
      const post = posts.find((p) => p.id === postId);
      if (!post) return sendJson(res, 404, { error: 'Пост не найден.' });
      const comments = Array.isArray(post.comments) ? post.comments : [];
      const cIdx = comments.findIndex((c) => c.id === commentId);
      if (cIdx === -1) return sendJson(res, 404, { error: 'Комментарий не найден.' });
      const comment = comments[cIdx];
      if (comment.authorId !== auth.user.id && post.authorId !== auth.user.id) {
        return sendJson(res, 403, { error: 'Нет прав на удаление этого комментария.' });
      }
      comments.splice(cIdx, 1);
      post.comments = comments;
      savePosts(posts);
      return sendJson(res, 200, { post: serializePost(post, auth.users, auth.user.id) });
    }

    // =========================================================================
    // LIVE GPS TRACKING (strictly confirmed friends only, active only)
    // =========================================================================

    if (req.method === 'GET' && pathname === '/api/live/friends') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const requests = loadFriendships();
      const friendIds = getAcceptedFriendIds(auth.user.id, requests);
      const list = [];
      for (const fId of friendIds) {
        if (!isUserLive(fId)) continue;
        const entry = liveLocations.get(fId);
        const friendUser = auth.users.find((u) => u.id === fId);
        if (entry && friendUser) {
          list.push(buildLiveFriendPayload(friendUser, entry));
        }
      }
      return sendJson(res, 200, { friends: list });
    }

    if (req.method === 'POST' && pathname === '/api/live/update') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const body = await readBody(req);
      const payload = updateLiveLocationForUser(auth.user, body);
      if (!payload) {
        return sendJson(res, 400, { error: 'Некорректные координаты GPS.' });
      }
      return sendJson(res, 200, { ok: true, updatedAt: payload.updatedAt });
    }

    if (req.method === 'POST' && pathname === '/api/live/stop') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      stopLiveLocationForUser(auth.user.id);
      return sendJson(res, 200, { ok: true });
    }

    // =========================================================================
    // REALTIME CHATS (1-on-1 conversations with pagination & read receipts)
    // =========================================================================

    if (req.method === 'GET' && pathname === '/api/chats') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const store = loadMessagesStore();
      const myId = auth.user.id;
      const conversations = store.conversations
        .filter((c) => Array.isArray(c.participants) && c.participants.includes(myId))
        .map((c) => {
          const partnerId = c.participants.find((id) => id !== myId) || myId;
          const partnerUser = auth.users.find((u) => u.id === partnerId);
          const convMessages = store.messages.filter((m) => m.conversationId === c.id);
          const lastMsg = convMessages.length
            ? convMessages.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
            : null;
          const unreadCount = convMessages.filter(
            (m) => m.senderId !== myId && !(Array.isArray(m.readBy) && m.readBy.includes(myId))
          ).length;
          return {
            id: c.id,
            partner: buildAuthorCard(partnerUser),
            lastMessage: lastMsg ? serializeChatMessage(lastMsg) : null,
            unreadCount,
            updatedAt: lastMsg?.createdAt || c.updatedAt || c.createdAt,
          };
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return sendJson(res, 200, { conversations });
    }

    if (req.method === 'POST' && pathname === '/api/chats/open') {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const body = await readBody(req);
      const partnerId = String(body.partnerId || '').trim();
      if (!partnerId || partnerId === auth.user.id) {
        return sendJson(res, 400, { error: 'Некорректный собеседник.' });
      }
      const partnerUser = auth.users.find((u) => u.id === partnerId);
      if (!partnerUser) {
        return sendJson(res, 404, { error: 'Пользователь не найден.' });
      }
      const store = loadMessagesStore();
      let conv = store.conversations.find(
        (c) =>
          Array.isArray(c.participants) &&
          c.participants.length === 2 &&
          c.participants.includes(auth.user.id) &&
          c.participants.includes(partnerId)
      );
      if (!conv) {
        const now = new Date().toISOString();
        conv = {
          id: crypto.randomUUID(),
          participants: [auth.user.id, partnerId],
          createdAt: now,
          updatedAt: now,
        };
        store.conversations.push(conv);
        saveMessagesStore(store);
      }
      const convMessages = store.messages.filter((m) => m.conversationId === conv.id);
      const lastMsg = convMessages.length
        ? convMessages.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
        : null;
      const unreadCount = convMessages.filter(
        (m) => m.senderId !== auth.user.id && !(Array.isArray(m.readBy) && m.readBy.includes(auth.user.id))
      ).length;
      return sendJson(res, 200, {
        conversation: {
          id: conv.id,
          partner: buildAuthorCard(partnerUser),
          lastMessage: lastMsg ? serializeChatMessage(lastMsg) : null,
          unreadCount,
          updatedAt: lastMsg?.createdAt || conv.updatedAt || conv.createdAt,
        },
      });
    }

    const chatMsgMatch = pathname.match(/^\/api\/chats\/([^/]+)\/messages$/);
    if (req.method === 'GET' && chatMsgMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const convId = decodeURIComponent(chatMsgMatch[1]);
      const store = loadMessagesStore();
      const conv = store.conversations.find((c) => c.id === convId);
      if (!conv || !conv.participants.includes(auth.user.id)) {
        return sendJson(res, 403, { error: 'Нет доступа к этому диалогу.' });
      }
      const before = url.searchParams.get('before') || '';
      const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 30)));
      let convMsgs = store.messages
        .filter((m) => m.conversationId === convId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      if (before) {
        convMsgs = convMsgs.filter((m) => m.createdAt < before);
      }
      const slice = convMsgs.slice(0, limit).reverse();
      return sendJson(res, 200, {
        messages: slice.map(serializeChatMessage),
        hasMore: convMsgs.length > limit,
      });
    }

    if (req.method === 'POST' && chatMsgMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const convId = decodeURIComponent(chatMsgMatch[1]);
      const store = loadMessagesStore();
      const conv = store.conversations.find((c) => c.id === convId);
      if (!conv || !conv.participants.includes(auth.user.id)) {
        return sendJson(res, 403, { error: 'Нет доступа к этому диалогу.' });
      }
      const body = await readBody(req);
      const rawClientId = String(body.clientId || req.headers['x-client-id'] || '').trim();
      const clientId = rawClientId && rawClientId.length <= 120 ? rawClientId : undefined;
      if (clientId) {
        const duplicateMsg = store.messages.find(
          (m) =>
            m.conversationId === convId &&
            m.senderId === auth.user.id &&
            m.clientId === clientId
        );
        if (duplicateMsg) {
          return sendJson(res, 200, { message: serializeChatMessage(duplicateMsg) });
        }
      }

      const text = String(body.text || '').trim();
      let photoUrl = null;
      if (body.photoDataUrl && typeof body.photoDataUrl === 'string' && body.photoDataUrl.startsWith('data:image/')) {
        photoUrl = saveImageDataUrl(body.photoDataUrl, MAX_POST_PHOTO_BYTES, 'chat');
      }
      if (!text && !photoUrl) {
        return sendJson(res, 400, { error: 'Сообщение не может быть пустым.' });
      }
      if (text.length > 2000) {
        return sendJson(res, 400, { error: 'Сообщение слишком длинное (макс. 2000 символов).' });
      }
      const now = new Date().toISOString();
      const msg = {
        id: crypto.randomUUID(),
        ...(clientId ? { clientId } : {}),
        conversationId: convId,
        senderId: auth.user.id,
        text,
        photoUrl,
        createdAt: now,
        readBy: [auth.user.id],
      };
      store.messages.push(msg);
      conv.updatedAt = now;
      saveMessagesStore(store);

      const serialized = serializeChatMessage(msg);
      for (const pId of conv.participants) {
        emitToUser(pId, {
          type: 'chat:message',
          conversationId: convId,
          message: serialized,
        });
      }
      return sendJson(res, 201, { message: serialized });
    }

    const chatReadMatch = pathname.match(/^\/api\/chats\/([^/]+)\/read$/);
    if (req.method === 'POST' && chatReadMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const convId = decodeURIComponent(chatReadMatch[1]);
      const store = loadMessagesStore();
      const conv = store.conversations.find((c) => c.id === convId);
      if (!conv || !conv.participants.includes(auth.user.id)) {
        return sendJson(res, 403, { error: 'Нет доступа к этому диалогу.' });
      }
      let changed = false;
      for (const m of store.messages) {
        if (m.conversationId === convId && m.senderId !== auth.user.id) {
          if (!Array.isArray(m.readBy)) m.readBy = [m.senderId];
          if (!m.readBy.includes(auth.user.id)) {
            m.readBy.push(auth.user.id);
            changed = true;
          }
        }
      }
      if (changed) {
        saveMessagesStore(store);
        const now = new Date().toISOString();
        for (const pId of conv.participants) {
          if (pId !== auth.user.id) {
            emitToUser(pId, {
              type: 'chat:read',
              conversationId: convId,
              readerId: auth.user.id,
              readAt: now,
            });
          }
        }
      }
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    const status = err?.status || 500;
    const message = status < 500 ? err.message : 'Внутренняя ошибка сервера.';
    if (status >= 500) console.error('[server error]', err);
    return sendJson(res, status, { error: message });
  }
});

// Attach WebSocket server for realtime presence, live GPS, typing & chat events
attachWebSocketServer(server, {
  path: '/ws',
  onConnection(client, url) {
    const token = url.searchParams.get('token') || '';
    const payload = verifyJwt(token);
    if (!payload || (payload.typ && payload.typ !== 'access')) {
      client.close(4001, 'Unauthorized');
      return false;
    }
    const users = loadUsers();
    const user = users.find((u) => u.id === payload.sub);
    if (!user || (user.tokenVersion || 1) !== (payload.ver || 1)) {
      client.close(4001, 'Unauthorized');
      return false;
    }

    const userId = user.id;
    let set = onlineSockets.get(userId);
    const wasOnline = Boolean(set && set.size > 0);
    if (!set) {
      set = new Set();
      onlineSockets.set(userId, set);
    }
    set.add(client);

    if (!wasOnline) {
      emitToFriends(userId, {
        type: 'presence',
        userId,
        isOnline: true,
        lastSeenAt: user.lastSeenAt || null,
      });
    }

    client.sendJson({ type: 'welcome', userId, time: new Date().toISOString() });

    client.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'ping') {
        client.sendJson({ type: 'pong', time: Date.now() });
        return;
      }
      if (msg.type === 'live:update') {
        const freshUsers = loadUsers();
        const freshUser = freshUsers.find((u) => u.id === userId) || user;
        updateLiveLocationForUser(freshUser, msg);
        return;
      }
      if (msg.type === 'live:stop') {
        stopLiveLocationForUser(userId);
        return;
      }
      if (msg.type === 'chat:typing' && msg.conversationId) {
        const store = loadMessagesStore();
        const conv = store.conversations.find((c) => c.id === msg.conversationId);
        if (conv && conv.participants.includes(userId)) {
          for (const pId of conv.participants) {
            if (pId !== userId) {
              emitToUser(pId, {
                type: 'chat:typing',
                conversationId: conv.id,
                userId,
                isTyping: Boolean(msg.isTyping),
              });
            }
          }
        }
      }
    });

    client.on('close', () => {
      const currentSet = onlineSockets.get(userId);
      if (currentSet) {
        currentSet.delete(client);
        if (currentSet.size === 0) {
          onlineSockets.delete(userId);
          const nowIso = new Date().toISOString();
          const allUsers = loadUsers();
          const u = allUsers.find((item) => item.id === userId);
          if (u) {
            u.lastSeenAt = nowIso;
            saveUsers(allUsers);
          }
          emitToFriends(userId, {
            type: 'presence',
            userId,
            isOnline: false,
            lastSeenAt: nowIso,
          });
        }
      }
    });

    return true;
  },
});

// Periodically expire inactive live GPS broadcasts & send keepalive pings
setInterval(() => {
  const nowMs = Date.now();
  for (const [userId, entry] of liveLocations.entries()) {
    if (nowMs - entry.updatedAtMs > LIVE_TTL_MS) {
      liveLocations.delete(userId);
      emitToFriends(userId, { type: 'live:stop', userId });
    }
  }
  for (const set of onlineSockets.values()) {
    for (const client of set) {
      if (client.isOpen()) client.ping();
    }
  }
}, 25000).unref();

server.listen(PORT, HOST, () => {
  console.log(`VELOPRUSHKA Friends API + WebSocket listening on http://${HOST}:${PORT}`);
  console.log(`Data directory: ${DATA_DIR}`);
  console.log(`Invite code required: ${INVITE_CODE ? 'yes' : 'no'}`);
  console.log(`Reset link base URL: ${PUBLIC_APP_URL}`);
});
