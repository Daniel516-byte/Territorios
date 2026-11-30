import { fetchJsonWithCache, normalizeCacheKey } from '../utils/offlineCache';

export interface NominatimResult {
  display_name: string;
  lat: string;
  lon: string;
  address?: Record<string, string>;
}

function buildSearchKey(query: string, limit: number) {
  return `nominatim-search:${limit}:${normalizeCacheKey(query)}`;
}

function buildReverseKey(lat: number, lng: number) {
  return `nominatim-reverse:${lat.toFixed(5)},${lng.toFixed(5)}`;
}

export async function searchPlaces(query: string, limit = 5): Promise<NominatimResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const cacheKey = buildSearchKey(trimmed, limit);
  return fetchJsonWithCache(cacheKey, async () => {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(trimmed)}&format=json&limit=${limit}&countrycodes=co`, {
      headers: { 'Accept-Language': 'es' },
    });
    if (!res.ok) throw new Error(`Nominatim search failed: ${res.status}`);
    return res.json() as Promise<NominatimResult[]>;
  }, []);
}

export async function reverseGeocode(lat: number, lng: number): Promise<string> {
  const cacheKey = buildReverseKey(lat, lng);
  const results = await fetchJsonWithCache(cacheKey, async () => {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&accept-language=es`);
    if (!res.ok) throw new Error(`Nominatim reverse failed: ${res.status}`);
    const data = await res.json() as NominatimResult;
    return data;
  }, null);

  return results?.address?.road
    || results?.address?.neighbourhood
    || results?.address?.suburb
    || results?.display_name?.split(',')[0]
    || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}
