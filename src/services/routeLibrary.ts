import type { SavedRoute } from '../types';

const ROUTES_KEY = 'veloprushka_saved_routes_v1';
const MAX_ROUTES = 30;

export function loadSavedRoutes(): SavedRoute[] {
  try {
    const raw = localStorage.getItem(ROUTES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRouteToLibrary(
  route: Omit<SavedRoute, 'id' | 'createdAt'>
): SavedRoute {
  const entry: SavedRoute = {
    ...route,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
  };
  const existing = loadSavedRoutes();
  const next = [entry, ...existing].slice(0, MAX_ROUTES);
  try {
    localStorage.setItem(ROUTES_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return entry;
}

export function deleteSavedRoute(id: string): SavedRoute[] {
  const next = loadSavedRoutes().filter((r) => r.id !== id);
  try {
    localStorage.setItem(ROUTES_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}
