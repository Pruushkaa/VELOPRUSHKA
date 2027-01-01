import type {
  AuthSession,
  AuthUser,
  BackupData,
  ChatMessage,
  PostRideCard,
  SocialAuthor,
  SocialPost,
  SocialProfile,
  WeatherCondition,
} from '../types';
import {
  generateClientId,
  networkDb,
  type LocalPendingMessageRecord,
  type LocalPendingPostRecord,
  type LocalProfilePatchRecord,
  type SyncAvatarPayload,
  type SyncChatPayload,
  type SyncPostPayload,
  type SyncProfileUpdatePayload,
  type SyncQueueRecord,
  type SyncRidePayload,
} from './db';
import {
  getTransportStatus,
  invalidateSwrCache,
  normalizeNetworkError,
  reportTransportSuccess,
  type ApiRequestOptions,
  type NetworkError,
} from './http';

const LEGACY_RIDES_KEY = 'veloprushka_offline_rides_v1';
const LEGACY_POSTS_KEY = 'veloprushka_offline_posts_v1';
const LEGACY_MESSAGES_KEY = 'veloprushka_offline_messages_v1';
const LAST_SYNC_ERROR_KEY = 'veloprushka_sync_last_error_v1';

const BASE_QUEUE_BACKOFF_MS = 1_500;
const MAX_QUEUE_BACKOFF_MS = 60_000;
const MAX_CLIENT_ERROR_ATTEMPTS = 3;

export interface SyncErrorDetail {
  url: string;
  method: string;
  status: number | null;
  code: string;
  message: string;
  rawDetail?: string;
  action: string;
  at: string;
}

export interface SyncQueueSnapshot {
  pendingCount: number;
  syncingCount: number;
  failedCount: number;
  activeCount: number;
  totalCount: number;
  isFlushing: boolean;
  lastSyncedAt: number | null;
  lastError: string | null;
  lastErrorDetail: SyncErrorDetail | null;
}

export type SyncDomainEvent =
  | { type: 'ride:synced'; clientId: string; session: AuthSession }
  | { type: 'post:queued'; clientId: string; post: SocialPost }
  | { type: 'post:synced'; clientId: string; post: SocialPost; session: AuthSession }
  | { type: 'chat:queued'; clientId: string; conversationId: string; message: ChatMessage }
  | {
      type: 'chat:synced';
      clientId: string;
      conversationId: string;
      message: ChatMessage;
      session: AuthSession;
    }
  | {
      type: 'profile:synced';
      clientId: string;
      user: AuthUser;
      profile: SocialProfile;
      session: AuthSession;
    }
  | { type: 'task:failed'; clientId: string; entityKey: string; error: string };

export interface SyncWorkerAdapter {
  getSession: () => AuthSession | null;
  onSessionUpdated: (session: AuthSession) => void;
  authedRequest: <T>(
    session: AuthSession,
    path: string,
    options?: ApiRequestOptions
  ) => Promise<{ data: T; session: AuthSession }>;
  exportLocalBackup: () => Promise<BackupData>;
}

type QueueStatusListener = (snapshot: SyncQueueSnapshot) => void;
type QueueEventListener = (event: SyncDomainEvent) => void;

export function buildOptimisticPost(
  record: LocalPendingPostRecord,
  author: SocialAuthor
): SocialPost {
  return {
    id: record.clientId,
    clientId: record.clientId,
    authorId: record.authorId,
    author,
    text: record.text,
    photos: record.photos,
    rideCard: record.rideCard,
    likesCount: 0,
    likedByMe: false,
    commentsCount: 0,
    comments: [],
    canEdit: false,
    createdAt: record.createdAt,
    updatedAt: record.createdAt,
    deliveryStatus: record.status,
  };
}

export function buildOptimisticChatMessage(record: LocalPendingMessageRecord): ChatMessage {
  return {
    id: record.clientId,
    clientId: record.clientId,
    conversationId: record.conversationId,
    senderId: record.senderId,
    text: record.text,
    photoUrl: record.photoDataUrl,
    createdAt: record.createdAt,
    readBy: [record.senderId],
    deliveryStatus: record.status,
  };
}

export function applyLocalProfilePatch(
  profile: SocialProfile,
  patch: LocalProfilePatchRecord | null | undefined
): SocialProfile {
  if (!patch) return profile;
  return {
    ...profile,
    displayName: patch.displayName !== undefined ? patch.displayName : profile.displayName,
    nickname: patch.nickname !== undefined ? patch.nickname || null : profile.nickname,
    bio: patch.bio !== undefined ? patch.bio : profile.bio,
    bikeModel: patch.bikeModel !== undefined ? patch.bikeModel || null : profile.bikeModel,
    avatarUrl: patch.hasAvatarChange ? patch.avatarDataUrl ?? null : profile.avatarUrl,
  };
}

function loadStoredErrorDetail(): SyncErrorDetail | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LAST_SYNC_ERROR_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SyncErrorDetail;
    return parsed && typeof parsed.message === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

function saveStoredErrorDetail(detail: SyncErrorDetail | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (!detail) {
      localStorage.removeItem(LAST_SYNC_ERROR_KEY);
    } else {
      localStorage.setItem(LAST_SYNC_ERROR_KEY, JSON.stringify(detail));
    }
  } catch {
    // ignore storage errors
  }
}

function getActionEndpointHint(task: SyncQueueRecord, serverUrl?: string): { method: string; url: string } {
  const base = (serverUrl || '').replace(/\/+$/, '');
  switch (task.action) {
    case 'ride:sync':
      return { method: 'PUT', url: `${base}/api/sync` };
    case 'post:create':
      return { method: 'POST', url: `${base}/api/posts` };
    case 'chat:send': {
      const convId = (task.payload as SyncChatPayload).conversationId;
      return { method: 'POST', url: `${base}/api/chats/${encodeURIComponent(convId)}/messages` };
    }
    case 'profile:update':
      return { method: 'PUT', url: `${base}/api/profile/me` };
    case 'profile:avatar':
      return { method: 'POST', url: `${base}/api/profile/avatar` };
  }
}

class OfflineSyncQueue {
  private adapter: SyncWorkerAdapter | null = null;
  private statusListeners = new Set<QueueStatusListener>();
  private eventListeners = new Set<QueueEventListener>();

  private activeFlushPromise: Promise<void> | null = null;
  private reflushRequested = false;
  private retryTimer: number | null = null;
  private migrationDone = false;

  private snapshot: SyncQueueSnapshot = {
    pendingCount: 0,
    syncingCount: 0,
    failedCount: 0,
    activeCount: 0,
    totalCount: 0,
    isFlushing: false,
    lastSyncedAt: null,
    lastError: loadStoredErrorDetail()?.message ?? null,
    lastErrorDetail: loadStoredErrorDetail(),
  };

  configure(adapter: SyncWorkerAdapter): void {
    this.adapter = adapter;
    void this.init();
  }

  async init(): Promise<void> {
    if (!this.migrationDone) {
      this.migrationDone = true;
      await this.migrateLegacyLocalStorageQueues();
      await this.recoverInterruptedSyncingTasks();
    }
    await this.refreshSnapshot();
  }

  getStatus(): SyncQueueSnapshot {
    return { ...this.snapshot };
  }

  subscribeStatus(listener: QueueStatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.getStatus());
    void this.refreshSnapshot();
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  subscribeEvents(listener: QueueEventListener): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  private emitStatus(): void {
    const snap = this.getStatus();
    for (const fn of this.statusListeners) {
      try {
        fn(snap);
      } catch {
        // ignore listener errors
      }
    }
  }

  private emitEvent(event: SyncDomainEvent): void {
    for (const fn of this.eventListeners) {
      try {
        fn(event);
      } catch {
        // ignore listener errors
      }
    }
  }

  async refreshSnapshot(): Promise<SyncQueueSnapshot> {
    try {
      const all = await networkDb.syncQueue.toArray();
      let pendingCount = 0;
      let syncingCount = 0;
      let failedCount = 0;
      let latestErr: string | null = this.snapshot.lastError;

      for (const item of all) {
        if (item.status === 'pending') pendingCount += 1;
        else if (item.status === 'syncing') syncingCount += 1;
        else if (item.status === 'failed') {
          failedCount += 1;
          if (item.lastError) latestErr = item.lastError;
        }
      }

      this.snapshot = {
        ...this.snapshot,
        pendingCount,
        syncingCount,
        failedCount,
        activeCount: pendingCount + syncingCount,
        totalCount: pendingCount + syncingCount + failedCount,
        lastError: latestErr,
      };
      this.emitStatus();
    } catch {
      // ignore IndexedDB read errors
    }
    return this.getStatus();
  }

  /**
   * Resets any tasks left in 'syncing' state if the WebView was killed mid-request.
   */
  private async recoverInterruptedSyncingTasks(): Promise<void> {
    try {
      const interrupted = await networkDb.syncQueue.where('status').equals('syncing').toArray();
      if (interrupted.length > 0) {
        await networkDb.transaction(
          'rw',
          [networkDb.syncQueue, networkDb.localPosts, networkDb.localMessages],
          async () => {
            for (const task of interrupted) {
              if (task.seq !== undefined) {
                await networkDb.syncQueue.update(task.seq, { status: 'pending' });
              }
              if (task.action === 'post:create') {
                await networkDb.localPosts.update(task.clientId, { status: 'pending' });
              } else if (task.action === 'chat:send') {
                await networkDb.localMessages.update(task.clientId, { status: 'pending' });
              }
            }
          }
        );
      }
    } catch {
      // ignore
    }
  }

  /**
   * Seamless one-time migration from legacy localStorage offline queues into IndexedDB.
   */
  private async migrateLegacyLocalStorageQueues(): Promise<void> {
    if (typeof localStorage === 'undefined') return;
    try {
      const rawRides = localStorage.getItem(LEGACY_RIDES_KEY);
      if (rawRides) {
        const parsed = JSON.parse(rawRides) as Array<{
          id?: string;
          bikeId: number;
          distanceKm: number;
          avgSpeedKmh?: number;
          condition: WeatherCondition;
          createdAt?: string;
        }>;
        if (Array.isArray(parsed) && parsed.length > 0) {
          const last = parsed[parsed.length - 1];
          await this.enqueueRideSync({
            clientId: last.id || generateClientId('ride'),
            bikeId: last.bikeId,
            distanceKm: last.distanceKm,
            avgSpeedKmh: last.avgSpeedKmh,
            condition: last.condition || 'dry',
            autoFlush: false,
          });
        }
        localStorage.removeItem(LEGACY_RIDES_KEY);
      }

      const rawPosts = localStorage.getItem(LEGACY_POSTS_KEY);
      if (rawPosts) {
        const parsed = JSON.parse(rawPosts) as Array<{
          id?: string;
          text: string;
          photos: string[];
          rideCard?: PostRideCard | null;
          createdAt?: string;
        }>;
        if (Array.isArray(parsed)) {
          const authorId = this.adapter?.getSession()?.user.id || 'me';
          for (const draft of parsed) {
            const clientId = draft.id || generateClientId('post');
            const createdAt = draft.createdAt || new Date().toISOString();
            await networkDb.localPosts.put({
              clientId,
              authorId,
              text: draft.text || '',
              photos: Array.isArray(draft.photos) ? draft.photos : [],
              rideCard: draft.rideCard ?? null,
              status: 'pending',
              createdAt,
            });
            await networkDb.syncQueue.put({
              clientId,
              entityType: 'post',
              entityKey: 'posts:author',
              action: 'post:create',
              payload: {
                text: draft.text || '',
                photos: Array.isArray(draft.photos) ? draft.photos : [],
                rideCard: draft.rideCard ?? null,
              },
              status: 'pending',
              attempts: 0,
              createdAt,
              updatedAt: createdAt,
              nextRetryAt: 0,
            });
          }
        }
        localStorage.removeItem(LEGACY_POSTS_KEY);
      }

      const rawMsgs = localStorage.getItem(LEGACY_MESSAGES_KEY);
      if (rawMsgs) {
        const parsed = JSON.parse(rawMsgs) as Array<{
          id?: string;
          conversationId: string;
          text: string;
          createdAt?: string;
        }>;
        if (Array.isArray(parsed)) {
          const senderId = this.adapter?.getSession()?.user.id || 'me';
          for (const msg of parsed) {
            if (!msg.conversationId) continue;
            const clientId = msg.id || generateClientId('msg');
            const createdAt = msg.createdAt || new Date().toISOString();
            await networkDb.localMessages.put({
              clientId,
              conversationId: msg.conversationId,
              senderId,
              text: msg.text || '',
              photoDataUrl: null,
              status: 'pending',
              createdAt,
            });
            await networkDb.syncQueue.put({
              clientId,
              entityType: 'chat',
              entityKey: `chat:${msg.conversationId}`,
              action: 'chat:send',
              payload: {
                conversationId: msg.conversationId,
                text: msg.text || '',
                photoDataUrl: null,
              },
              status: 'pending',
              attempts: 0,
              createdAt,
              updatedAt: createdAt,
              nextRetryAt: 0,
            });
          }
        }
        localStorage.removeItem(LEGACY_MESSAGES_KEY);
      }
    } catch {
      // ignore migration parse errors
    }
  }

  // ==========================================================================
  // Local-First Mutation Enqueue APIs (Single Source of Truth in IndexedDB)
  // ==========================================================================

  /**
   * Queues cloud snapshot sync after a ride is recorded or imported into IndexedDB.
   * Coalesces multiple pending ride snapshot uploads under entityKey = "rides:snapshot".
   */
  async enqueueRideSync(params: {
    clientId?: string;
    rideLocalId?: number;
    bikeId: number;
    distanceKm: number;
    avgSpeedKmh?: number;
    condition: WeatherCondition;
    autoFlush?: boolean;
  }): Promise<string> {
    const clientId = params.clientId || generateClientId('ride');
    const now = new Date().toISOString();
    const payload: SyncRidePayload = {
      rideLocalId: params.rideLocalId,
      bikeId: params.bikeId,
      distanceKm: params.distanceKm,
      avgSpeedKmh: params.avgSpeedKmh,
      condition: params.condition,
    };

    const existingPending = await networkDb.syncQueue
      .where('entityKey')
      .equals('rides:snapshot')
      .filter((item) => item.status === 'pending')
      .first();

    if (existingPending && existingPending.seq !== undefined) {
      await networkDb.syncQueue.update(existingPending.seq, {
        payload,
        updatedAt: now,
        nextRetryAt: 0,
      });
      await this.refreshSnapshot();
      if (params.autoFlush !== false) {
        void this.flush();
      }
      return existingPending.clientId;
    }

    await networkDb.syncQueue.add({
      clientId,
      entityType: 'ride',
      entityKey: 'rides:snapshot',
      action: 'ride:sync',
      payload,
      status: 'pending',
      attempts: 0,
      createdAt: now,
      updatedAt: now,
      nextRetryAt: 0,
    });

    await this.refreshSnapshot();
    if (params.autoFlush !== false) {
      void this.flush();
    }
    return clientId;
  }

  /**
   * Saves a new post locally in IndexedDB first with a unique clientId, returns an immediate
   * optimistic SocialPost for UI rendering, and schedules background delivery.
   */
  async enqueuePost(params: {
    author: SocialAuthor;
    text: string;
    photos: string[];
    rideCard: PostRideCard | null;
  }): Promise<{ clientId: string; optimisticPost: SocialPost }> {
    const clientId = generateClientId('post');
    const now = new Date().toISOString();

    const localRecord: LocalPendingPostRecord = {
      clientId,
      authorId: params.author.id,
      text: params.text,
      photos: params.photos,
      rideCard: params.rideCard,
      status: 'pending',
      createdAt: now,
    };

    const queueRecord: SyncQueueRecord = {
      clientId,
      entityType: 'post',
      entityKey: 'posts:author',
      action: 'post:create',
      payload: {
        text: params.text,
        photos: params.photos,
        rideCard: params.rideCard,
      },
      status: 'pending',
      attempts: 0,
      createdAt: now,
      updatedAt: now,
      nextRetryAt: 0,
    };

    await networkDb.transaction('rw', [networkDb.localPosts, networkDb.syncQueue], async () => {
      await networkDb.localPosts.put(localRecord);
      await networkDb.syncQueue.add(queueRecord);
    });

    const optimisticPost = buildOptimisticPost(localRecord, params.author);
    await this.refreshSnapshot();
    this.emitEvent({ type: 'post:queued', clientId, post: optimisticPost });
    void this.flush();

    return { clientId, optimisticPost };
  }

  async getLocalPendingPosts(authorId?: string): Promise<LocalPendingPostRecord[]> {
    try {
      const list = authorId
        ? await networkDb.localPosts.where('authorId').equals(authorId).toArray()
        : await networkDb.localPosts.toArray();
      return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch {
      return [];
    }
  }

  /**
   * Saves a chat message locally in IndexedDB first with a unique clientId,
   * returns an optimistic ChatMessage immediately, and flushes strictly in conversation FIFO order.
   */
  async enqueueChatMessage(params: {
    conversationId: string;
    senderId: string;
    text?: string;
    photoDataUrl?: string | null;
  }): Promise<{ clientId: string; optimisticMessage: ChatMessage }> {
    const clientId = generateClientId('msg');
    const now = new Date().toISOString();
    const cleanText = (params.text || '').trim();
    const photoDataUrl = params.photoDataUrl ?? null;

    const localMsg: LocalPendingMessageRecord = {
      clientId,
      conversationId: params.conversationId,
      senderId: params.senderId,
      text: cleanText,
      photoDataUrl,
      status: 'pending',
      createdAt: now,
    };

    const queueRecord: SyncQueueRecord = {
      clientId,
      entityType: 'chat',
      entityKey: `chat:${params.conversationId}`,
      action: 'chat:send',
      payload: {
        conversationId: params.conversationId,
        text: cleanText,
        photoDataUrl,
      },
      status: 'pending',
      attempts: 0,
      createdAt: now,
      updatedAt: now,
      nextRetryAt: 0,
    };

    await networkDb.transaction('rw', [networkDb.localMessages, networkDb.syncQueue], async () => {
      await networkDb.localMessages.put(localMsg);
      await networkDb.syncQueue.add(queueRecord);
    });

    const optimisticMessage = buildOptimisticChatMessage(localMsg);
    await this.refreshSnapshot();
    this.emitEvent({
      type: 'chat:queued',
      clientId,
      conversationId: params.conversationId,
      message: optimisticMessage,
    });
    void this.flush();

    return { clientId, optimisticMessage };
  }

  async getLocalPendingMessages(conversationId: string): Promise<LocalPendingMessageRecord[]> {
    try {
      const list = await networkDb.localMessages
        .where('conversationId')
        .equals(conversationId)
        .toArray();
      return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    } catch {
      return [];
    }
  }

  /**
   * Saves profile field edits locally in IndexedDB first and enqueues strict FIFO sync for "profile:me".
   */
  async enqueueProfileUpdate(params: {
    userId: string;
    payload: SyncProfileUpdatePayload;
  }): Promise<string> {
    const clientId = generateClientId('prof');
    const now = new Date().toISOString();

    await networkDb.transaction(
      'rw',
      [networkDb.localProfilePatch, networkDb.syncQueue],
      async () => {
        const prev = await networkDb.localProfilePatch.get(params.userId);
        await networkDb.localProfilePatch.put({
          id: params.userId,
          clientId,
          displayName:
            params.payload.displayName !== undefined
              ? params.payload.displayName
              : prev?.displayName,
          nickname:
            params.payload.nickname !== undefined ? params.payload.nickname : prev?.nickname,
          bio: params.payload.bio !== undefined ? params.payload.bio : prev?.bio,
          bikeModel:
            params.payload.bikeModel !== undefined ? params.payload.bikeModel : prev?.bikeModel,
          avatarDataUrl: prev?.avatarDataUrl,
          hasAvatarChange: prev?.hasAvatarChange,
          updatedAt: now,
        });

        await networkDb.syncQueue.add({
          clientId,
          entityType: 'profile',
          entityKey: 'profile:me',
          action: 'profile:update',
          payload: params.payload,
          status: 'pending',
          attempts: 0,
          createdAt: now,
          updatedAt: now,
          nextRetryAt: 0,
        });
      }
    );

    await this.refreshSnapshot();
    void this.flush();
    return clientId;
  }

  /**
   * Saves avatar change locally in IndexedDB first and enqueues strict FIFO sync for "profile:me".
   */
  async enqueueAvatarUpload(params: {
    userId: string;
    avatarDataUrl: string | null;
  }): Promise<string> {
    const clientId = generateClientId('avatar');
    const now = new Date().toISOString();

    await networkDb.transaction(
      'rw',
      [networkDb.localProfilePatch, networkDb.syncQueue],
      async () => {
        const prev = await networkDb.localProfilePatch.get(params.userId);
        await networkDb.localProfilePatch.put({
          ...prev,
          id: params.userId,
          clientId,
          avatarDataUrl: params.avatarDataUrl,
          hasAvatarChange: true,
          updatedAt: now,
        });

        await networkDb.syncQueue.add({
          clientId,
          entityType: 'profile',
          entityKey: 'profile:me',
          action: 'profile:avatar',
          payload: { avatarDataUrl: params.avatarDataUrl },
          status: 'pending',
          attempts: 0,
          createdAt: now,
          updatedAt: now,
          nextRetryAt: 0,
        });
      }
    );

    await this.refreshSnapshot();
    void this.flush();
    return clientId;
  }

  async getLocalProfilePatch(userId: string): Promise<LocalProfilePatchRecord | null> {
    try {
      return (await networkDb.localProfilePatch.get(userId)) ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Completely clears all pending/failed sync tasks and local optimistic drafts,
   * unblocking the queue and resetting diagnostic error banners.
   */
  async clearQueue(): Promise<void> {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.reflushRequested = false;

    try {
      await networkDb.transaction(
        'rw',
        [
          networkDb.syncQueue,
          networkDb.localPosts,
          networkDb.localMessages,
          networkDb.localProfilePatch,
        ],
        async () => {
          await Promise.all([
            networkDb.syncQueue.clear(),
            networkDb.localPosts.clear(),
            networkDb.localMessages.clear(),
            networkDb.localProfilePatch.clear(),
          ]);
        }
      );
    } catch {
      // ignore IndexedDB errors
    }

    saveStoredErrorDetail(null);
    this.snapshot = {
      ...this.snapshot,
      pendingCount: 0,
      syncingCount: 0,
      failedCount: 0,
      activeCount: 0,
      totalCount: 0,
      lastError: null,
      lastErrorDetail: null,
    };

    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      reportTransportSuccess();
    }

    this.emitStatus();
  }

  private recordTaskErrorDetail(
    task: SyncQueueRecord,
    netErr: NetworkError,
    serverUrl?: string
  ): SyncErrorDetail {
    const fallback = getActionEndpointHint(task, serverUrl);
    const detail: SyncErrorDetail = {
      url: netErr.url || fallback.url,
      method: netErr.method || fallback.method,
      status: netErr.status,
      code: netErr.code,
      message: netErr.message,
      rawDetail: netErr.rawDetail,
      action: task.action,
      at: new Date().toISOString(),
    };
    saveStoredErrorDetail(detail);
    this.snapshot = {
      ...this.snapshot,
      lastError: detail.message,
      lastErrorDetail: detail,
    };
    return detail;
  }

  private async evictBrokenTask(task: SyncQueueRecord, userId: string): Promise<void> {
    try {
      if (task.seq !== undefined) {
        await networkDb.syncQueue.delete(task.seq);
      }
      if (task.action === 'post:create') {
        await networkDb.localPosts.update(task.clientId, { status: 'failed' });
      } else if (task.action === 'chat:send') {
        await networkDb.localMessages.update(task.clientId, { status: 'failed' });
      } else if (task.action === 'profile:update' || task.action === 'profile:avatar') {
        const remaining = await networkDb.syncQueue
          .where('entityKey')
          .equals('profile:me')
          .count();
        if (remaining === 0) {
          await networkDb.localProfilePatch.delete(userId);
        }
      }
    } catch {
      // ignore
    }
  }

  /**
   * Flushes queued mutations to the server.
   * - Single-worker mutex prevents concurrent flushes across tabs/events.
   * - Strict FIFO ordering per `entityKey` prevents out-of-order race conditions.
   * - `options.manual = true` resets backoff timers & retries failed items immediately.
   */
  async flush(options: { manual?: boolean } = {}): Promise<void> {
    const manual = Boolean(options.manual);

    if (this.retryTimer !== null && manual) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    if (this.activeFlushPromise) {
      this.reflushRequested = true;
      return this.activeFlushPromise;
    }

    this.activeFlushPromise = this.runFlushLoop(manual).finally(() => {
      this.activeFlushPromise = null;
      this.snapshot = { ...this.snapshot, isFlushing: false };
      this.emitStatus();
    });

    return this.activeFlushPromise;
  }

  private async runFlushLoop(initialManual: boolean): Promise<void> {
    let manualPass = initialManual;

    do {
      this.reflushRequested = false;

      if (!this.adapter) return;
      let session = this.adapter.getSession();
      if (!session) {
        await this.refreshSnapshot();
        return;
      }

      if (!manualPass) {
        const transport = getTransportStatus();
        const browserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
        if (!transport.connected || browserOffline) {
          await this.refreshSnapshot();
          return;
        }
      }

      const tasks = await networkDb.syncQueue.orderBy('seq').toArray();
      if (tasks.length === 0) {
        await this.refreshSnapshot();
        return;
      }

      this.snapshot = { ...this.snapshot, isFlushing: true };
      this.emitStatus();

      const blockedEntityKeys = new Set<string>();
      const now = Date.now();
      let earliestRetryAt: number | null = null;
      let abortRemainingDueToOffline = false;

      for (const task of tasks) {
        if (abortRemainingDueToOffline) break;

        // Preserve strict FIFO ordering inside each entity partition
        if (blockedEntityKeys.has(task.entityKey)) {
          continue;
        }

        if (task.status === 'failed' && !manualPass) {
          blockedEntityKeys.add(task.entityKey);
          continue;
        }

        if (!manualPass && task.nextRetryAt > now) {
          blockedEntityKeys.add(task.entityKey);
          if (earliestRetryAt === null || task.nextRetryAt < earliestRetryAt) {
            earliestRetryAt = task.nextRetryAt;
          }
          continue;
        }

        await this.markTaskStatus(task, 'syncing');

        try {
          session = await this.executeSingleTask(task, session);
          await this.completeTaskSuccess(task, session.user.id);
          saveStoredErrorDetail(null);
          this.snapshot = {
            ...this.snapshot,
            lastSyncedAt: Date.now(),
            lastError: null,
            lastErrorDetail: null,
          };
        } catch (rawErr) {
          const netErr = normalizeNetworkError(rawErr);
          this.recordTaskErrorDetail(task, netErr, session?.serverUrl);
          blockedEntityKeys.add(task.entityKey);

          const nextAttempts = task.attempts + 1;

          // Client 4xx errors (except 408 Request Timeout & 429 Rate Limit) and PARSE_ERROR
          // must NEVER retry infinitely in background: mark failed, and remove from queue after 3 attempts.
          const isClient4xxOrParseError =
            netErr.code === 'PARSE_ERROR' ||
            (netErr.status !== null &&
              netErr.status >= 400 &&
              netErr.status < 500 &&
              netErr.status !== 408 &&
              netErr.status !== 429);

          const isNonGateway500 =
            netErr.status === 500 && nextAttempts >= MAX_CLIENT_ERROR_ATTEMPTS;

          if (isClient4xxOrParseError || isNonGateway500) {
            if (nextAttempts >= MAX_CLIENT_ERROR_ATTEMPTS) {
              await this.evictBrokenTask(task, session.user.id);
            } else {
              await this.markTaskStatus(task, 'failed', {
                attempts: nextAttempts,
                lastError: netErr.message,
                nextRetryAt: 0,
              });
            }
            this.emitEvent({
              type: 'task:failed',
              clientId: task.clientId,
              entityKey: task.entityKey,
              error: netErr.message,
            });
            if (netErr.code === 'AUTH_ERROR') {
              break;
            }
          } else {
            const backoff =
              Math.min(
                MAX_QUEUE_BACKOFF_MS,
                BASE_QUEUE_BACKOFF_MS * Math.pow(2, Math.min(6, task.attempts))
              ) + Math.floor(Math.random() * 500);
            const nextRetryAt = Date.now() + backoff;

            await this.markTaskStatus(task, 'pending', {
              attempts: nextAttempts,
              lastError: netErr.message,
              nextRetryAt,
            });

            if (earliestRetryAt === null || nextRetryAt < earliestRetryAt) {
              earliestRetryAt = nextRetryAt;
            }

            if (netErr.isOffline || netErr.code === 'TIMEOUT') {
              abortRemainingDueToOffline = true;
            }
          }
        }

        await this.refreshSnapshot();
      }

      if (earliestRetryAt !== null) {
        this.scheduleRetryTimer(Math.max(500, earliestRetryAt - Date.now()));
      }

      manualPass = false;
    } while (this.reflushRequested);

    await this.refreshSnapshot();
  }

  private scheduleRetryTimer(delayMs: number): void {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
    }
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      void this.flush();
    }, delayMs);
  }

  private async markTaskStatus(
    task: SyncQueueRecord,
    status: SyncQueueRecord['status'],
    extra?: { attempts?: number; lastError?: string | null; nextRetryAt?: number }
  ): Promise<void> {
    const now = new Date().toISOString();
    try {
      if (task.seq !== undefined) {
        await networkDb.syncQueue.update(task.seq, {
          status,
          updatedAt: now,
          ...(extra?.attempts !== undefined ? { attempts: extra.attempts } : {}),
          ...(extra?.lastError !== undefined ? { lastError: extra.lastError } : {}),
          ...(extra?.nextRetryAt !== undefined ? { nextRetryAt: extra.nextRetryAt } : {}),
        });
      }
      if (task.action === 'post:create') {
        await networkDb.localPosts.update(task.clientId, {
          status,
          lastError: extra?.lastError ?? null,
        });
      } else if (task.action === 'chat:send') {
        await networkDb.localMessages.update(task.clientId, {
          status,
          lastError: extra?.lastError ?? null,
        });
      }
    } catch {
      // ignore
    }
  }

  private async completeTaskSuccess(task: SyncQueueRecord, userId: string): Promise<void> {
    try {
      if (task.seq !== undefined) {
        await networkDb.syncQueue.delete(task.seq);
      }
      if (task.action === 'post:create') {
        await networkDb.localPosts.delete(task.clientId);
      } else if (task.action === 'chat:send') {
        await networkDb.localMessages.delete(task.clientId);
      } else if (task.action === 'profile:update' || task.action === 'profile:avatar') {
        const remainingProfileTasks = await networkDb.syncQueue
          .where('entityKey')
          .equals('profile:me')
          .count();
        if (remainingProfileTasks === 0) {
          await networkDb.localProfilePatch.delete(userId);
        }
      }
    } catch {
      // ignore
    }
  }

  private async executeSingleTask(task: SyncQueueRecord, session: AuthSession): Promise<AuthSession> {
    if (!this.adapter) return session;

    switch (task.action) {
      case 'ride:sync': {
        const backup = await this.adapter.exportLocalBackup();
        const { data, session: next } = await this.adapter.authedRequest<{
          ok: boolean;
          updatedAt: string;
          user: AuthUser;
        }>(session, '/api/sync', {
          method: 'PUT',
          body: { data: backup, clientId: task.clientId },
          clientId: task.clientId,
          isUpload: true,
        });
        const updatedSession: AuthSession = { ...next, user: data.user };
        this.adapter.onSessionUpdated(updatedSession);
        await invalidateSwrCache('profile:me:', true);
        await invalidateSwrCache('friends:', true);
        this.emitEvent({
          type: 'ride:synced',
          clientId: task.clientId,
          session: updatedSession,
        });
        return updatedSession;
      }

      case 'post:create': {
        const payload = task.payload as SyncPostPayload;
        const { data, session: next } = await this.adapter.authedRequest<{ post: SocialPost }>(
          session,
          '/api/posts',
          {
            method: 'POST',
            body: {
              text: payload.text,
              photos: payload.photos,
              rideCard: payload.rideCard,
              clientId: task.clientId,
            },
            clientId: task.clientId,
            idempotent: true,
            isUpload: payload.photos.length > 0,
          }
        );
        if (next.accessToken !== session.accessToken) {
          this.adapter.onSessionUpdated(next);
        }
        await invalidateSwrCache('feed:', true);
        await invalidateSwrCache('profile:me:', true);
        this.emitEvent({
          type: 'post:synced',
          clientId: task.clientId,
          post: data.post,
          session: next,
        });
        return next;
      }

      case 'chat:send': {
        const payload = task.payload as SyncChatPayload;
        const { data, session: next } = await this.adapter.authedRequest<{
          message: ChatMessage;
        }>(session, `/api/chats/${encodeURIComponent(payload.conversationId)}/messages`, {
          method: 'POST',
          body: {
            text: payload.text || undefined,
            photoDataUrl: payload.photoDataUrl || undefined,
            clientId: task.clientId,
          },
          clientId: task.clientId,
          idempotent: true,
          isUpload: Boolean(payload.photoDataUrl),
        });
        if (next.accessToken !== session.accessToken) {
          this.adapter.onSessionUpdated(next);
        }
        await invalidateSwrCache('chats:', true);
        this.emitEvent({
          type: 'chat:synced',
          clientId: task.clientId,
          conversationId: payload.conversationId,
          message: data.message,
          session: next,
        });
        return next;
      }

      case 'profile:update': {
        const payload = task.payload as SyncProfileUpdatePayload;
        const { data, session: next } = await this.adapter.authedRequest<{
          user: AuthUser;
          profile: SocialProfile;
        }>(session, '/api/profile/me', {
          method: 'PUT',
          body: { ...payload, clientId: task.clientId },
          clientId: task.clientId,
        });
        const updatedSession: AuthSession = { ...next, user: data.user };
        this.adapter.onSessionUpdated(updatedSession);
        await invalidateSwrCache('profile:me:', true);
        this.emitEvent({
          type: 'profile:synced',
          clientId: task.clientId,
          user: data.user,
          profile: data.profile,
          session: updatedSession,
        });
        return updatedSession;
      }

      case 'profile:avatar': {
        const payload = task.payload as SyncAvatarPayload;
        const { data, session: next } = await this.adapter.authedRequest<{
          avatarUrl: string | null;
          user: AuthUser;
          profile: SocialProfile;
        }>(session, '/api/profile/avatar', {
          method: 'POST',
          body: { avatarDataUrl: payload.avatarDataUrl, clientId: task.clientId },
          clientId: task.clientId,
          idempotent: true,
          isUpload: true,
        });
        const updatedSession: AuthSession = { ...next, user: data.user };
        this.adapter.onSessionUpdated(updatedSession);
        await invalidateSwrCache('profile:me:', true);
        this.emitEvent({
          type: 'profile:synced',
          clientId: task.clientId,
          user: data.user,
          profile: data.profile,
          session: updatedSession,
        });
        return updatedSession;
      }
    }
  }
}

export const syncQueue = new OfflineSyncQueue();
