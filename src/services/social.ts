import { authedRequest, normalizeServerUrl, rawRequest, saveAuthSession } from './auth';
import type {
  AuthSession,
  AuthUser,
  ChatConversation,
  ChatMessage,
  LiveFriend,
  PostRideCard,
  SocialPost,
  SocialProfile,
} from '../types';

export function resolveMediaUrl(serverUrl: string, pathOrUrl?: string | null): string | null {
  if (!pathOrUrl) return null;
  if (/^(https?:|data:|blob:)/i.test(pathOrUrl)) return pathOrUrl;
  const base = normalizeServerUrl(serverUrl);
  return `${base}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
}

export function getPublicAppUrl(): string {
  const envUrl = (import.meta.env.VITE_PUBLIC_URL as string | undefined)?.trim();
  if (envUrl) return envUrl.replace(/\/+$/, '');
  const apiUrl = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
  if (apiUrl) return apiUrl.replace(/\/+$/, '');
  return 'https://velo.kdnfx.space';
}

export function buildInviteUrl(inviteCode: string): string {
  const origin = getPublicAppUrl();
  return `${origin}/invite/${encodeURIComponent(inviteCode)}`;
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

export async function fetchMyProfile(session: AuthSession): Promise<{
  profile: SocialProfile;
  posts: SocialPost[];
  session: AuthSession;
}> {
  const { data, session: next } = await authedRequest<{
    profile: SocialProfile;
    posts: SocialPost[];
  }>(session, '/api/profile/me', { method: 'GET' });
  return { profile: data.profile, posts: data.posts || [], session: next };
}

export async function updateMyProfile(
  session: AuthSession,
  payload: { displayName?: string; nickname?: string; bio?: string; bikeModel?: string }
): Promise<{ user: AuthUser; profile: SocialProfile; session: AuthSession }> {
  const { data, session: next } = await authedRequest<{
    user: AuthUser;
    profile: SocialProfile;
  }>(session, '/api/profile/me', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  const updated: AuthSession = { ...next, user: data.user };
  saveAuthSession(updated);
  return { user: data.user, profile: data.profile, session: updated };
}

export async function uploadAvatar(
  session: AuthSession,
  avatarDataUrl: string | null
): Promise<{ avatarUrl: string | null; profile: SocialProfile; session: AuthSession }> {
  const { data, session: next } = await authedRequest<{
    avatarUrl: string | null;
    user: AuthUser;
    profile: SocialProfile;
  }>(session, '/api/profile/avatar', {
    method: 'POST',
    body: JSON.stringify({ avatarDataUrl }),
  });
  const updated: AuthSession = { ...next, user: data.user };
  saveAuthSession(updated);
  return { avatarUrl: data.avatarUrl, profile: data.profile, session: updated };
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
  return { inviteCode: data.inviteCode, session: updated };
}

export async function resolveInviteCode(
  serverUrl: string,
  code: string,
  session?: AuthSession | null
): Promise<SocialProfile> {
  if (session) {
    const { data } = await authedRequest<{ profile: SocialProfile }>(
      session,
      `/api/invite/${encodeURIComponent(code)}`,
      { method: 'GET' }
    );
    return data.profile;
  }
  const { ok, status, data } = await rawRequest<{ profile: SocialProfile }>(
    serverUrl,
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
  const { data, session: next } = await authedRequest<{
    profile: SocialProfile;
    posts: SocialPost[];
  }>(session, `/api/users/${encodeURIComponent(userId)}`, { method: 'GET' });
  return { profile: data.profile, posts: data.posts || [], session: next };
}

export async function searchUsers(
  session: AuthSession,
  query: string
): Promise<{ users: SocialProfile[]; session: AuthSession }> {
  const { data, session: next } = await authedRequest<{ users: SocialProfile[] }>(
    session,
    `/api/users/search?q=${encodeURIComponent(query)}`,
    { method: 'GET' }
  );
  return { users: data.users || [], session: next };
}

export async function fetchFriendsManage(session: AuthSession): Promise<{
  friends: SocialProfile[];
  incoming: SocialProfile[];
  outgoing: SocialProfile[];
  session: AuthSession;
}> {
  const { data, session: next } = await authedRequest<{
    friends: SocialProfile[];
    incoming: SocialProfile[];
    outgoing: SocialProfile[];
  }>(session, '/api/friends/manage', { method: 'GET' });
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
    body: JSON.stringify(target),
  });
  return { ...data, session: next };
}

export async function acceptFriendRequest(
  session: AuthSession,
  requestId: string
): Promise<AuthSession> {
  const { session: next } = await authedRequest<{ ok: boolean }>(
    session,
    `/api/friends/requests/${encodeURIComponent(requestId)}/accept`,
    { method: 'POST' }
  );
  return next;
}

export async function declineFriendRequest(
  session: AuthSession,
  requestId: string
): Promise<AuthSession> {
  const { session: next } = await authedRequest<{ ok: boolean }>(
    session,
    `/api/friends/requests/${encodeURIComponent(requestId)}/decline`,
    { method: 'POST' }
  );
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
  return next;
}

export async function fetchFeed(session: AuthSession): Promise<{
  posts: SocialPost[];
  session: AuthSession;
}> {
  const { data, session: next } = await authedRequest<{ posts: SocialPost[] }>(
    session,
    '/api/posts/feed',
    { method: 'GET' }
  );
  return { posts: data.posts || [], session: next };
}

export async function createPost(
  session: AuthSession,
  payload: {
    text: string;
    photos: string[];
    rideCard?: PostRideCard | null;
  }
): Promise<{ post: SocialPost; session: AuthSession }> {
  const { data, session: next } = await authedRequest<{ post: SocialPost }>(
    session,
    '/api/posts',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return { post: data.post, session: next };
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
      body: JSON.stringify(payload),
    }
  );
  return { post: data.post, session: next };
}

export async function deletePost(
  session: AuthSession,
  postId: string
): Promise<AuthSession> {
  const { session: next } = await authedRequest<{ ok: boolean }>(
    session,
    `/api/posts/${encodeURIComponent(postId)}`,
    { method: 'DELETE' }
  );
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
      body: JSON.stringify({ text }),
    }
  );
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
  return { post: data.post, session: next };
}

// ============================================================================
// Live GPS Tracking API
// ============================================================================

export async function fetchLiveFriends(session: AuthSession): Promise<{
  friends: LiveFriend[];
  session: AuthSession;
}> {
  const { data, session: next } = await authedRequest<{ friends: LiveFriend[] }>(
    session,
    '/api/live/friends',
    { method: 'GET' }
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
      body: JSON.stringify(payload),
    }
  );
  return next;
}

export async function stopLiveLocation(session: AuthSession): Promise<AuthSession> {
  const { session: next } = await authedRequest<{ ok: boolean }>(
    session,
    '/api/live/stop',
    { method: 'POST' }
  );
  return next;
}

// ============================================================================
// Realtime Chats API
// ============================================================================

export async function fetchConversations(session: AuthSession): Promise<{
  conversations: ChatConversation[];
  session: AuthSession;
}> {
  const { data, session: next } = await authedRequest<{ conversations: ChatConversation[] }>(
    session,
    '/api/chats',
    { method: 'GET' }
  );
  return { conversations: data.conversations || [], session: next };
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
      body: JSON.stringify({ partnerId }),
    }
  );
  return { conversation: data.conversation, session: next };
}

export async function fetchMessages(
  session: AuthSession,
  conversationId: string,
  options?: { before?: string; limit?: number }
): Promise<{ messages: ChatMessage[]; hasMore: boolean; session: AuthSession }> {
  const params = new URLSearchParams();
  if (options?.before) params.set('before', options.before);
  if (options?.limit) params.set('limit', String(options.limit));
  const qs = params.toString() ? `?${params.toString()}` : '';
  const { data, session: next } = await authedRequest<{
    messages: ChatMessage[];
    hasMore: boolean;
  }>(session, `/api/chats/${encodeURIComponent(conversationId)}/messages${qs}`, {
    method: 'GET',
  });
  return {
    messages: data.messages || [],
    hasMore: Boolean(data.hasMore),
    session: next,
  };
}

export async function sendChatMessage(
  session: AuthSession,
  conversationId: string,
  payload: { text?: string; photoDataUrl?: string }
): Promise<{ message: ChatMessage; session: AuthSession }> {
  const { data, session: next } = await authedRequest<{ message: ChatMessage }>(
    session,
    `/api/chats/${encodeURIComponent(conversationId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return { message: data.message, session: next };
}

export async function markConversationRead(
  session: AuthSession,
  conversationId: string
): Promise<AuthSession> {
  const { session: next } = await authedRequest<{ ok: boolean }>(
    session,
    `/api/chats/${encodeURIComponent(conversationId)}/read`,
    { method: 'POST' }
  );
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
