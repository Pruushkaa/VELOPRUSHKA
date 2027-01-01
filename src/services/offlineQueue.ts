import type { PostRideCard, WeatherCondition } from '../types';

const PENDING_RIDES_KEY = 'veloprushka_offline_rides_v1';
const PENDING_POSTS_KEY = 'veloprushka_offline_posts_v1';
const PENDING_MESSAGES_KEY = 'veloprushka_offline_messages_v1';

export interface PendingRideSync {
  id: string;
  bikeId: number;
  distanceKm: number;
  avgSpeedKmh?: number;
  condition: WeatherCondition;
  createdAt: string;
}

export interface PendingPostDraft {
  id: string;
  text: string;
  photos: string[];
  rideCard?: PostRideCard | null;
  createdAt: string;
}

export interface PendingMessageDraft {
  id: string;
  conversationId: string;
  text: string;
  createdAt: string;
}

function readList<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeList<T>(key: string, items: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // ignore quota / storage errors
  }
}

export function getPendingRides(): PendingRideSync[] {
  return readList<PendingRideSync>(PENDING_RIDES_KEY);
}

export function enqueuePendingRide(ride: Omit<PendingRideSync, 'id' | 'createdAt'>): PendingRideSync {
  const item: PendingRideSync = {
    ...ride,
    id: `ride_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  };
  const next = [...getPendingRides(), item].slice(-50);
  writeList(PENDING_RIDES_KEY, next);
  return item;
}

export function clearPendingRides(): void {
  writeList<PendingRideSync>(PENDING_RIDES_KEY, []);
}

export function getPendingPosts(): PendingPostDraft[] {
  return readList<PendingPostDraft>(PENDING_POSTS_KEY);
}

export function enqueuePendingPost(
  draft: Omit<PendingPostDraft, 'id' | 'createdAt'>
): PendingPostDraft {
  const item: PendingPostDraft = {
    ...draft,
    id: `post_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  };
  const next = [...getPendingPosts(), item].slice(-20);
  writeList(PENDING_POSTS_KEY, next);
  return item;
}

export function removePendingPost(id: string): void {
  const next = getPendingPosts().filter((p) => p.id !== id);
  writeList(PENDING_POSTS_KEY, next);
}

export function getPendingMessages(): PendingMessageDraft[] {
  return readList<PendingMessageDraft>(PENDING_MESSAGES_KEY);
}

export function enqueuePendingMessage(
  draft: Omit<PendingMessageDraft, 'id' | 'createdAt'>
): PendingMessageDraft {
  const item: PendingMessageDraft = {
    ...draft,
    id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  };
  const next = [...getPendingMessages(), item].slice(-100);
  writeList(PENDING_MESSAGES_KEY, next);
  return item;
}

export function removePendingMessage(id: string): void {
  const next = getPendingMessages().filter((m) => m.id !== id);
  writeList(PENDING_MESSAGES_KEY, next);
}

export function hasOfflineQueueItems(): boolean {
  return (
    getPendingRides().length > 0 ||
    getPendingPosts().length > 0 ||
    getPendingMessages().length > 0
  );
}
