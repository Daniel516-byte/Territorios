export type JsonCacheEntry<T> = {
  savedAt: number;
  value: T;
};

const MAX_CACHE_AGE_MS = 1000 * 60 * 60 * 24 * 30;

function readStorage<T>(key: string): JsonCacheEntry<T> | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as JsonCacheEntry<T>;
    if (!parsed || typeof parsed !== 'object' || !('value' in parsed) || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > MAX_CACHE_AGE_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeStorage<T>(key: string, value: T) {
  try {
    const entry: JsonCacheEntry<T> = { savedAt: Date.now(), value };
    localStorage.setItem(key, JSON.stringify(entry));
  } catch {
    // Ignore quota / privacy mode failures.
  }
}

export async function fetchJsonWithCache<T>(
  key: string,
  fetcher: () => Promise<T>,
  fallback?: T | null,
): Promise<T> {
  try {
    const value = await fetcher();
    writeStorage(key, value);
    return value;
  } catch (error) {
    const cached = readStorage<T>(key);
    if (cached) return cached.value;
    if (fallback !== undefined && fallback !== null) return fallback;
    throw error;
  }
}

export function getCachedJson<T>(key: string): T | null {
  return readStorage<T>(key)?.value ?? null;
}

export function setCachedJson<T>(key: string, value: T): void {
  writeStorage(key, value);
}

export function normalizeCacheKey(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim();
}
