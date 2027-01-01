import Dexie, { type Table } from 'dexie';
import type { PostRideCard, WeatherCondition } from '../types';

export type SyncEntityType = 'ride' | 'post' | 'chat' | 'profile';

export type SyncTaskAction =
  | 'ride:sync'
  | 'post:create'
  | 'chat:send'
  | 'profile:update'
  | 'profile:avatar';

export type SyncTaskStatus = 'pending' | 'syncing' | 'failed';

export interface SyncRidePayload {
  rideLocalId?: number;
  bikeId: number;
  distanceKm: number;
  avgSpeedKmh?: number;
  condition: WeatherCondition;
}

export interface SyncPostPayload {
  text: string;
  photos: string[];
  rideCard: PostRideCard | null;
}

export interface SyncChatPayload {
  conversationId: string;
  text: string;
  photoDataUrl?: string | null;
}

export interface SyncProfileUpdatePayload {
  displayName?: string;
  nickname?: string;
  bio?: string;
  bikeModel?: string;
}

export interface SyncAvatarPayload {
  avatarDataUrl: string | null;
}

export type SyncTaskPayload =
  | SyncRidePayload
  | SyncPostPayload
  | SyncChatPayload
  | SyncProfileUpdatePayload
  | SyncAvatarPayload;

export interface SyncQueueRecord {
  seq?: number;
  clientId: string;
  entityType: SyncEntityType;
  /**
   * Ordering partition key: tasks sharing the same entityKey are strictly flushed in FIFO order
   * (e.g. "chat:<conversationId>", "profile:me", "rides:snapshot", "post:<clientId>").
   */
  entityKey: string;
  action: SyncTaskAction;
  payload: SyncTaskPayload;
  status: SyncTaskStatus;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  nextRetryAt: number;
  lastError?: string | null;
}

export interface LocalPendingPostRecord {
  clientId: string;
  authorId: string;
  text: string;
  photos: string[];
  rideCard: PostRideCard | null;
  status: SyncTaskStatus;
  createdAt: string;
  lastError?: string | null;
}

export interface LocalPendingMessageRecord {
  clientId: string;
  conversationId: string;
  senderId: string;
  text: string;
  photoDataUrl: string | null;
  status: SyncTaskStatus;
  createdAt: string;
  lastError?: string | null;
}

export interface LocalProfilePatchRecord {
  id: string; // userId
  clientId: string;
  displayName?: string;
  nickname?: string;
  bio?: string;
  bikeModel?: string;
  avatarDataUrl?: string | null;
  hasAvatarChange?: boolean;
  updatedAt: string;
}

export interface HttpCacheRecord {
  key: string;
  data: unknown;
  savedAt: number;
  expiresAt: number;
  staleUntil: number;
}

class VeloprushkaNetworkDB extends Dexie {
  syncQueue!: Table<SyncQueueRecord, number>;
  localPosts!: Table<LocalPendingPostRecord, string>;
  localMessages!: Table<LocalPendingMessageRecord, string>;
  localProfilePatch!: Table<LocalProfilePatchRecord, string>;
  httpCache!: Table<HttpCacheRecord, string>;

  constructor() {
    super('VeloprushkaNetworkDB');
    this.version(1).stores({
      syncQueue: '++seq, &clientId, entityKey, entityType, status, createdAt, nextRetryAt',
      localPosts: '&clientId, authorId, status, createdAt',
      localMessages: '&clientId, conversationId, status, createdAt',
      localProfilePatch: 'id, clientId, updatedAt',
      httpCache: 'key, expiresAt, staleUntil, savedAt',
    });
  }
}

export const networkDb = new VeloprushkaNetworkDB();

export function generateClientId(prefix = 'cid'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  const rand2 = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}${rand2}`;
}
