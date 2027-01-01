import {
  applyLocalProfilePatch,
  buildOptimisticChatMessage,
  buildOptimisticPost,
  buildPublicInviteUrl,
  getNetworkConfig,
  invalidateSwrCache,
  networkDb,
  resolveMediaEndpointUrl,
  syncQueue,
  type LocalPendingMessageRecord,
} from '../network';
import {
  authedGetSwr,
  authedRequest,
  normalizeServerUrl,
  rawRequest,
  saveAuthSession,
} from './auth';
import type {
  AuthSession,
  AuthUser,
  ChatConversation,
  ChatMessage,
  LiveFriend,
  PostRideCard,
  SocialAuthor,
  SocialPost,
  SocialProfile,
} from '../types';

export function resolveMediaUrl(serverUrl: string, pathOrUrl?: string | null): string | null {
  return resolveMediaEndpointUrl(pathOrUrl, serverUrl);
}

export function getPublicAppUrl(): string {
  return getNetworkConfig().PUBLIC_URL;
}

export function buildInviteUrl(inviteCode: string): string {
  return buildPublicInviteUrl(inviteCode);
}

/**
 * Extract invite code from either a full URL (/invite/CODE or ?invite=CODE) or a bare code.
 */
export function extractInviteCode(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    const pathMatch = parsed.pathname.match(/\/invite\/([^/?#]+)/i);
    if (pathMatch?.[1]) return decodeURIComponent(pathMatch[1]);
    const param = parsed.searchParams.get('invite');
    if (param) return param.trim();
  } catch {
    // not a full URL — check relative path or bare code
  }

  const relMatch = trimmed.match(/\/invite\/([^/?#]+)/i);
  if (relMatch?.[1]) return decodeURIComponent(relMatch[1]);

  if (/^[a-zA-Z0-9_-]{4,32}$/.test(trimmed)) return trimmed;
  return null;
}

export function detectInviteCodeFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const pathMatch = window.location.pathname.match(/^\/invite\/([^/?#]+)/i);
  if (pathMatch?.[1]) return decodeURIComponent(pathMatch[1]);
  const param = new URLSearchParams(window.location.search).get('invite');
  return param ? param.trim() : null;
}

function buildAuthorFromSession(session: AuthSession, profile?: SocialProfile | null): SocialAuthor {
  return {
    id: session.user.id,
    displayName: profile?.displayName || session.user.displayName,
    nickname: profile?.nickname ?? session.user.nickname ?? null,
    avatarUrl: profile?.avatarUrl ?? session.user.avatarUrl ?? null,
    bikeModel: profile?.bikeModel ?? session.user.bikeModel ?? null,
    isOnline: true,
    lastSeenAt: null,
  };
}

function mergeLocalPostsWithServer(
  serverPosts: SocialPost[],
  optimisticPosts: SocialPost[]
): SocialPost[] {
  if (optimisticPosts.length === 0) return serverPosts;
  const knownClientIds = new Set(
    serverPosts.map((p) => p.clientId).filter((id): id is string => Boolean(id))
  );
  const knownIds = new Set(serverPosts.map((p) => p.id));
  const pendingToPrepend = optimisticPosts.filter(
    (op) => !knownIds.has(op.id) && (!op.clientId || !knownClientIds.has(op.clientId))
  );
  return [...pendingToPrepend, ...serverPosts];
}

export async function fetchMyProfile(
  session: AuthSession,
  options?: { forceRefresh?: boolean }
): Promise<{
  profile: SocialProfile;
  posts: SocialPost[];
  session: AuthSession;
  stale: boolean;
}> {
  const res = await authedGetSwr<{
    profile: SocialProfile;
    posts: SocialPost[];
  }>(session, '/api/profile/me', {
    cacheKey: `profile:me:${session.user.id}`,
    ttlMs: 90 * 1000,
    forceRefresh: options?.forceRefresh,
  });

  const [localPatch, localPendingPosts] = await Promise.all([
    syncQueue.getLocalProfilePatch(session.user.id),
    syncQueue.getLocalPendingPosts(session.user.id),
  ]);

  const patchedProfile = applyLocalProfilePatch(res.data.profile, localPatch);
  const author = buildAuthorFromSession(res.session, patchedProfile);
  const optimisticPosts = localPendingPosts.map((rec) => buildOptimisticPost(rec, author));
  const mergedPosts = mergeLocalPostsWithServer(res.data.posts || [], optimisticPosts);

  return {
    profile: {
      ...patchedProfile,
      postsCount: Math.max(patchedProfile.postsCount, mergedPosts.length),
    },
    posts: mergedPosts,
    session: res.session,
    stale: res.stale,
  };
}

/**
 * Offline-first profile update: writes to IndexedDB first with unique clientId,
 * updates local session/UI immediately, and syncs via persistent FIFO queue.
 */
export async function updateMyProfile(
  session: AuthSession,
  payload: { displayName?: string; nickname?: string; bio?: string; bikeModel?: string },
  currentProfile?: SocialProfile | null
): Promise<{ user: AuthUser; profile: SocialProfile; session: AuthSession; queued: boolean }> {
  const cleanPayload = {
    displayName: payload.displayName !== undefined ? payload.displayName.trim() : undefined,
    nickname:
      payload.nickname !== undefined ? payload.nickname.trim().replace(/^@/, '') : undefined,
    bio: payload.bio !== undefined ? payload.bio.trim() : undefined,
    bikeModel: payload.bikeModel !== undefined ? payload.bikeModel.trim() : undefined,
  };

  await syncQueue.enqueueProfileUpdate({
    userId: session.user.id,
    payload: cleanPayload,
  });

  const optimisticUser: AuthUser = {
    ...session.user,
    displayName: cleanPayload.displayName || session.user.displayName,
    nickname:
      cleanPayload.nickname !== undefined ? cleanPayload.nickname || null : session.user.nickname,
    bio: cleanPayload.bio !== undefined ? cleanPayload.bio : session.user.bio,
    bikeModel:
      cleanPayload.bikeModel !== undefined
        ? cleanPayload.bikeModel || null
        : session.user.bikeModel,
  };

  const baseProfile: SocialProfile = currentProfile ?? {
    id: session.user.id,
    displayName: optimisticUser.displayName,
    nickname: optimisticUser.nickname,
    bio: optimisticUser.bio || '',
    bikeModel: optimisticUser.bikeModel,
    avatarUrl: optimisticUser.avatarUrl,
    inviteCode: optimisticUser.inviteCode,
    totalKm: 0,
    ridesCount: 0,
    friendsCount: 0,
    postsCount: 0,
    lastSyncedAt: optimisticUser.lastSyncedAt,
    relationship: 'self',
    requestId: null,
  };

  const optimisticProfile: SocialProfile = {
    ...baseProfile,
    displayName: optimisticUser.displayName,
    nickname: optimisticUser.nickname,
    bio: optimisticUser.bio || '',
    bikeModel: optimisticUser.bikeModel,
  };

  const updatedSession: AuthSession = { ...session, user: optimisticUser };
  saveAuthSession(updatedSession);

  return {
    user: optimisticUser,
    profile: optimisticProfile,
    session: updatedSession,
    queued: true,
  };
}

/**
 * Offline-first avatar upload: persists dataUrl in IndexedDB first with unique clientId
 * and syncs sequentially for "profile:me".
 */
export async function uploadAvatar(
  session: AuthSession,
  avatarDataUrl: string | null,
  currentProfile?: SocialProfile | null
): Promise<{
  avatarUrl: string | null;
  profile: SocialProfile;
  session: AuthSession;
  queued: boolean;
}> {
  await syncQueue.enqueueAvatarUpload({
    userId: session.user.id,
    avatarDataUrl,
  });

  const optimisticUser: AuthUser = {
    ...session.user,
    avatarUrl: avatarDataUrl,
  };

  const baseProfile: SocialProfile = currentProfile ?? {
    id: session.user.id,
    displayName: optimisticUser.displayName,
    nickname: optimisticUser.nickname,
    bio: optimisticUser.bio || '',
    bikeModel: optimisticUser.bikeModel,
    avatarUrl: avatarDataUrl,
    inviteCode: optimisticUser.inviteCode,
    totalKm: 0,
    ridesCount: 0,
    friendsCount: 0,
    postsCount: 0,
    lastSyncedAt: optimisticUser.lastSyncedAt,
    relationship: 'self',
    requestId: null,
  };

  const optimisticProfile: SocialProfile = {
    ...baseProfile,
    avatarUrl: avatarDataUrl,
  };

  const updatedSession: AuthSession = { ...session, user: optimisticUser };
  saveAuthSession(updatedSession);

  return {
    avatarUrl: avatarDataUrl,
    profile: optimisticProfile,
    session: updatedSession,
    queued: true,
  };
}

export async function regenerateInviteCode(session: AuthSession): Promise<{
  inviteCode: string;
  session: AuthSession;
}> {
  const { data, session: next } = await authedRequest<{
    inviteCode: string;
    user: AuthUser;
  }>(session, '/api/invite/regenerate', { method: 'POST' });
  const updated: AuthSession = { ...next, user: data.user };
  saveAuthSession(updated);
  await invalidateSwrCache(`profile:me:${session.user.id}`);
  return { inviteCode: data.inviteCode, session: updated };
}

export async function resolveInviteCode(
  serverUrl: string,
  code: string,
  session?: AuthSession | null
): Promise<SocialProfile> {
  if (session) {
    const { data } = await authedGetSwr<{ profile: SocialProfile }>(
      session,
      `/api/invite/${encodeURIComponent(code)}`,
      {
        cacheKey: `invite:${code.toLowerCase()}`,
        ttlMs: 60 * 1000,
      }
    );
    return data.profile;
  }
  const base = normalizeServerUrl(serverUrl);
  const { ok, status, data } = await rawRequest<{ profile: SocialProfile }>(
    base,
    `/api/invite/${encodeURIComponent(code)}`,
    { method: 'GET' }
  );
  if (!ok) {
    throw new Error(data.error || `Не удалось открыть приглашение (${status})`);
  }
  return data.profile;
}

export async function fetchUserProfile(
  session: AuthSession,
  userId: string
): Promise<{ profile: SocialProfile; posts: SocialPost[]; session: AuthSession }> {
  const { data, session: next } = await authedGetSwr<{
    profile: SocialProfile;
    posts: SocialPost[];
  }>(session, `/api/users/${encodeURIComponent(userId)}`, {
    cacheKey: `profile:user:${userId}`,
    ttlMs: 90 * 1000,
  });
  return { profile: data.profile, posts: data.posts || [], session: next };
}

export async function searchUsers(
  session: AuthSession,
  query: string
): Promise<{ users: SocialProfile[]; session: AuthSession }> {
  const { data, session: next } = await authedGetSwr<{ users: SocialProfile[] }>(
    session,
    `/api/users/search?q=${encodeURIComponent(query)}`,
    {
      cacheKey: `users:search:${query.trim().toLowerCase()}`,
      ttlMs: 45 * 1000,
    }
  );
  return { users: data.users || [], session: next };
}

export async function fetchFriendsManage(
  session: AuthSession,
  options?: { forceRefresh?: boolean }
): Promise<{
  friends: SocialProfile[];
  incoming: SocialProfile[];
  outgoing: SocialProfile[];
  session: AuthSession;
}> {
  const { data, session: next } = await authedGetSwr<{
    friends: SocialProfile[];
    incoming: SocialProfile[];
    outgoing: SocialProfile[];
  }>(session, '/api/friends/manage', {
    cacheKey: `friends:manage:${session.user.id}`,
    ttlMs: 90 * 1000,
    forceRefresh: options?.forceRefresh,
  });
  return {
    friends: data.friends || [],
    incoming: data.incoming || [],
    outgoing: data.outgoing || [],
    session: next,
  };
}

export async function sendFriendRequest(
  session: AuthSession,
  target: { targetUserId?: string; inviteCode?: string }
): Promise<{
  status: 'friends' | 'outgoing';
  requestId: string;
  targetId: string;
  targetName?: string;
  message: string;
  session: AuthSession;
}> {
  const { data, session: next } = await authedRequest<{
    status: 'friends' | 'outgoing';
    requestId: string;
    targetId: string;
    targetName?: string;
    message: string;
  }>(session, '/api/friends/request', {
    method: 'POST',
    body: target,
    idempotent: true,
  });
  await invalidateSwrCache('friends:', true);
  await invalidateSwrCache('profile:', true);
  return { ...data, session: next };
}

export async function acceptFriendRequest(
  session: AuthSession,
  requestId: string
): Promise<AuthSession> {
  const { session: next } = await authedRequest<{ ok: boolean }>(
    session,
    `/api/friends/requests/${encodeURIComponent(requestId)}/accept`,
    { method: 'POST', idempotent: true }
  );
  await invalidateSwrCache('friends:', true);
  await invalidateSwrCache('feed:', true);
  await invalidateSwrCache('profile:', true);
  return next;
}

export async function declineFriendRequest(
  session: AuthSession,
  requestId: string
): Promise<AuthSession> {
  const { session: next } = await authedRequest<{ ok: boolean }>(
    session,
    `/api/friends/requests/${encodeURIComponent(requestId)}/decline`,
    { method: 'POST', idempotent: true }
  );
  await invalidateSwrCache('friends:', true);
  await invalidateSwrCache('profile:', true);
  return next;
}

export async function removeFriend(
  session: AuthSession,
  userId: string
): Promise<AuthSession> {
  const { session: next } = await authedRequest<{ ok: boolean }>(
    session,
    `/api/friends/${encodeURIComponent(userId)}`,
    { method: 'DELETE' }
  );
  await invalidateSwrCache('friends:', true);
  await invalidateSwrCache('feed:', true);
  await invalidateSwrCache('profile:', true);
  return next;
}

export async function fetchFeed(
  session: AuthSession,
  options?: { forceRefresh?: boolean }
): Promise<{
  posts: SocialPost[];
  session: AuthSession;
  stale: boolean;
}> {
  const res = await authedGetSwr<{ posts: SocialPost[] }>(session, '/api/posts/feed', {
    cacheKey: `feed:${session.user.id}`,
    ttlMs: 60 * 1000,
    forceRefresh: options?.forceRefresh,
  });

  const localPendingPosts = await syncQueue.getLocalPendingPosts(session.user.id);
  const author = buildAuthorFromSession(res.session);
  const optimisticPosts = localPendingPosts.map((rec) => buildOptimisticPost(rec, author));
  const merged = mergeLocalPostsWithServer(res.data.posts || [], optimisticPosts);

  return {
    posts: merged,
    session: res.session,
    stale: res.stale,
  };
}

/**
 * Offline-first post creation: saves post locally in IndexedDB with unique clientId,
 * returns optimistic SocialPost immediately, and syncs via persistent queue.
 */
export async function createPost(
  session: AuthSession,
  payload: {
    text: string;
    photos: string[];
    rideCard?: PostRideCard | null;
  },
  authorOverride?: SocialAuthor
): Promise<{ post: SocialPost; clientId: string; session: AuthSession }> {
  const author = authorOverride ?? buildAuthorFromSession(session);
  const { clientId, optimisticPost } = await syncQueue.enqueuePost({
    author,
    text: payload.text,
    photos: payload.photos,
    rideCard: payload.rideCard ?? null,
  });
  return { post: optimisticPost, clientId, session };
}

export async function updatePost(
  session: AuthSession,
  postId: string,
  payload: {
    text?: string;
    keepPhotos?: string[];
    newPhotos?: string[];
    rideCard?: PostRideCard | null;
  }
): Promise<{ post: SocialPost; session: AuthSession }> {
  const { data, session: next } = await authedRequest<{ post: SocialPost }>(
    session,
    `/api/posts/${encodeURIComponent(postId)}`,
    {
      method: 'PUT',
      body: payload,
      isUpload: Boolean(payload.newPhotos && payload.newPhotos.length > 0),
    }
  );
  await invalidateSwrCache('feed:', true);
  await invalidateSwrCache('profile:', true);
  return { post: data.post, session: next };
}

export async function deletePost(
  session: AuthSession,
  postId: string
): Promise<AuthSession> {
  // If deleting a local unsent optimistic post, remove directly from IndexedDB
  if (postId.startsWith('post_')) {
    await networkDb.transaction('rw', [networkDb.localPosts, networkDb.syncQueue], async () => {
      await networkDb.localPosts.delete(postId);
      await networkDb.syncQueue.where('clientId').equals(postId).delete();
    });
    await syncQueue.refreshSnapshot();
    return session;
  }

  const { session: next } = await authedRequest<{ ok: boolean }>(
    session,
    `/api/posts/${encodeURIComponent(postId)}`,
    { method: 'DELETE' }
  );
  await invalidateSwrCache('feed:', true);
  await invalidateSwrCache('profile:', true);
  return next;
}

export async function togglePostLike(
  session: AuthSession,
  postId: string
): Promise<{ likesCount: number; likedByMe: boolean; session: AuthSession }> {
  const { data, session: next } = await authedRequest<{
    likesCount: number;
    likedByMe: boolean;
  }>(session, `/api/posts/${encodeURIComponent(postId)}/like`, { method: 'POST' });
  await invalidateSwrCache('feed:', true);
  await invalidateSwrCache('profile:', true);
  return { ...data, session: next };
}

export async function addPostComment(
  session: AuthSession,
  postId: string,
  text: string
): Promise<{ post: SocialPost; session: AuthSession }> {
  const { data, session: next } = await authedRequest<{ post: SocialPost }>(
    session,
    `/api/posts/${encodeURIComponent(postId)}/comments`,
    {
      method: 'POST',
      body: { text },
    }
  );
  await invalidateSwrCache('feed:', true);
  await invalidateSwrCache('profile:', true);
  return { post: data.post, session: next };
}

export async function deletePostComment(
  session: AuthSession,
  postId: string,
  commentId: string
): Promise<{ post: SocialPost; session: AuthSession }> {
  const { data, session: next } = await authedRequest<{ post: SocialPost }>(
    session,
    `/api/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
    { method: 'DELETE' }
  );
  await invalidateSwrCache('feed:', true);
  await invalidateSwrCache('profile:', true);
  return { post: data.post, session: next };
}

// ============================================================================
// Live GPS Tracking API
// ============================================================================

export async function fetchLiveFriends(session: AuthSession): Promise<{
  friends: LiveFriend[];
  session: AuthSession;
}> {
  const { data, session: next } = await authedGetSwr<{ friends: LiveFriend[] }>(
    session,
    '/api/live/friends',
    {
      cacheKey: `live:friends:${session.user.id}`,
      ttlMs: 15 * 1000,
    }
  );
  return { friends: data.friends || [], session: next };
}

export async function pushLiveLocation(
  session: AuthSession,
  payload: { lat: number; lon: number; speedKmh: number }
): Promise<AuthSession> {
  const { session: next } = await authedRequest<{ ok: boolean }>(
    session,
    '/api/live/update',
    {
      method: 'POST',
      body: payload,
      retries: 1,
      idempotent: true,
    }
  );
  return next;
}

export async function stopLiveLocation(session: AuthSession): Promise<AuthSession> {
  const { session: next } = await authedRequest<{ ok: boolean }>(
    session,
    '/api/live/stop',
    { method: 'POST', idempotent: true }
  );
  return next;
}

// ============================================================================
// Realtime Chats API (with Offline-First IndexedDB Queue & SWR Cache)
// ============================================================================

export async function fetchConversations(
  session: AuthSession,
  options?: { forceRefresh?: boolean }
): Promise<{
  conversations: ChatConversation[];
  session: AuthSession;
}> {
  const { data, session: next } = await authedGetSwr<{ conversations: ChatConversation[] }>(
    session,
    '/api/chats',
    {
      cacheKey: `chats:list:${session.user.id}`,
      ttlMs: 45 * 1000,
      forceRefresh: options?.forceRefresh,
    }
  );

  const serverList = data.conversations || [];
  let pendingMsgs: LocalPendingMessageRecord[] = [];
  try {
    pendingMsgs = await networkDb.localMessages.toArray();
  } catch {
    pendingMsgs = [];
  }

  if (pendingMsgs.length === 0) {
    return { conversations: serverList, session: next };
  }

  const latestLocalByConv = new Map<string, ChatMessage>();
  for (const m of pendingMsgs) {
    const prev = latestLocalByConv.get(m.conversationId);
    if (!prev || m.createdAt > prev.createdAt) {
      latestLocalByConv.set(m.conversationId, buildOptimisticChatMessage(m));
    }
  }

  const merged = serverList.map((conv) => {
    const localLast = latestLocalByConv.get(conv.id);
    if (localLast && (!conv.lastMessage || localLast.createdAt >= conv.lastMessage.createdAt)) {
      return {
        ...conv,
        lastMessage: localLast,
        updatedAt: localLast.createdAt,
      };
    }
    return conv;
  });

  merged.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { conversations: merged, session: next };
}

export async function openConversation(
  session: AuthSession,
  partnerId: string
): Promise<{ conversation: ChatConversation; session: AuthSession }> {
  const { data, session: next } = await authedRequest<{ conversation: ChatConversation }>(
    session,
    '/api/chats/open',
    {
      method: 'POST',
      body: { partnerId },
      idempotent: true,
    }
  );
  await invalidateSwrCache(`chats:list:${session.user.id}`);
  return { conversation: data.conversation, session: next };
}

export async function fetchMessages(
  session: AuthSession,
  conversationId: string,
  options?: { before?: string; limit?: number; forceRefresh?: boolean }
): Promise<{ messages: ChatMessage[]; hasMore: boolean; session: AuthSession }> {
  const params = new URLSearchParams();
  if (options?.before) params.set('before', options.before);
  if (options?.limit) params.set('limit', String(options.limit));
  const qs = params.toString() ? `?${params.toString()}` : '';
  const path = `/api/chats/${encodeURIComponent(conversationId)}/messages${qs}`;

  let serverMessages: ChatMessage[];
  let hasMore: boolean;
  let nextSession: AuthSession;

  if (!options?.before) {
    const res = await authedGetSwr<{ messages: ChatMessage[]; hasMore: boolean }>(
      session,
      path,
      {
        cacheKey: `chats:msgs:${conversationId}`,
        ttlMs: 30 * 1000,
        forceRefresh: options?.forceRefresh,
      }
    );
    serverMessages = res.data.messages || [];
    hasMore = Boolean(res.data.hasMore);
    nextSession = res.session;
  } else {
    const res = await authedRequest<{ messages: ChatMessage[]; hasMore: boolean }>(
      session,
      path,
      { method: 'GET' }
    );
    serverMessages = res.data.messages || [];
    hasMore = Boolean(res.data.hasMore);
    nextSession = res.session;
  }

  if (!options?.before) {
    const pendingLocal = await syncQueue.getLocalPendingMessages(conversationId);
    if (pendingLocal.length > 0) {
      const knownIds = new Set(serverMessages.map((m) => m.id));
      const knownClientIds = new Set(
        serverMessages.map((m) => m.clientId).filter((id): id is string => Boolean(id))
      );
      const optimistic = pendingLocal
        .map(buildOptimisticChatMessage)
        .filter((m) => !knownIds.has(m.id) && (!m.clientId || !knownClientIds.has(m.clientId)));
      serverMessages = [...serverMessages, ...optimistic];
    }
  }

  return {
    messages: serverMessages,
    hasMore,
    session: nextSession,
  };
}

/**
 * Offline-first chat message send: saves locally in IndexedDB with unique clientId,
 * returns optimistic ChatMessage immediately, and flushes strictly in conversation FIFO order.
 */
export async function sendChatMessage(
  session: AuthSession,
  conversationId: string,
  payload: { text?: string; photoDataUrl?: string }
): Promise<{ message: ChatMessage; clientId: string; session: AuthSession }> {
  const { clientId, optimisticMessage } = await syncQueue.enqueueChatMessage({
    conversationId,
    senderId: session.user.id,
    text: payload.text,
    photoDataUrl: payload.photoDataUrl ?? null,
  });
  return {
    message: optimisticMessage,
    clientId,
    session,
  };
}

export async function markConversationRead(
  session: AuthSession,
  conversationId: string
): Promise<AuthSession> {
  const { session: next } = await authedRequest<{ ok: boolean }>(
    session,
    `/api/chats/${encodeURIComponent(conversationId)}/read`,
    { method: 'POST', idempotent: true }
  );
  await invalidateSwrCache(`chats:list:${session.user.id}`);
  return next;
}

export function formatLastSeen(isOnline?: boolean, lastSeenAt?: string | null): string {
  if (isOnline) return 'в сети';
  if (!lastSeenAt) return 'был(а) недавно';
  try {
    const diffSec = Math.floor((Date.now() - new Date(lastSeenAt).getTime()) / 1000);
    if (diffSec < 60) return 'был(а) только что';
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `был(а) ${mins} мин назад`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `был(а) ${hrs} ч назад`;
    return `был(а) ${new Date(lastSeenAt).toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' })}`;
  } catch {
    return 'не в сети';
  }
}

export function formatSecondsAgo(iso: string): string {
  try {
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (diffSec < 5) return 'только что';
    if (diffSec < 60) return `${diffSec} сек назад`;
    const mins = Math.floor(diffSec / 60);
    return `${mins} мин назад`;
  } catch {
    return 'недавно';
  }
}
