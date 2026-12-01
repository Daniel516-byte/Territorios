import { db, doc, onSnapshot } from './firebase';

export const LA_MESA_APP_ID = 'la-mesa';

export const APP_FEATURE_IDS = [
  'map', 'search', 'directions', 'layers', 's13', 'territories', 'students', 'reports', 'offline', 'refresh',
] as const;

export type AppFeatureId = typeof APP_FEATURE_IDS[number];
export type AppFeatureFlags = Record<AppFeatureId, boolean>;

export const DEFAULT_APP_FEATURES: AppFeatureFlags = {
  map: true,
  search: true,
  directions: true,
  layers: true,
  s13: true,
  territories: true,
  students: true,
  reports: true,
  offline: true,
  refresh: true,
};

export function readAppFeatureFlags(rawFeatures: unknown): AppFeatureFlags {
  const flags = { ...DEFAULT_APP_FEATURES };
  if (!Array.isArray(rawFeatures)) return flags;
  for (const value of rawFeatures) {
    if (!value || typeof value !== 'object') continue;
    const feature = value as { id?: unknown; enabled?: unknown };
    if (typeof feature.id === 'string' && feature.id in flags && typeof feature.enabled === 'boolean') {
      flags[feature.id as AppFeatureId] = feature.enabled;
    }
  }
  return flags;
}

export function subscribeLaMesaFeatures(
  onUpdate: (features: AppFeatureFlags) => void,
  onError?: (error: Error) => void,
): () => void {
  return onSnapshot(
    doc(db, 'adminApps', LA_MESA_APP_ID),
    snapshot => onUpdate(snapshot.exists() ? readAppFeatureFlags(snapshot.data().features) : DEFAULT_APP_FEATURES),
    error => onError?.(error),
  );
}
