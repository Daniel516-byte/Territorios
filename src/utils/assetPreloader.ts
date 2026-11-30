/**
 * assetPreloader.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Load order:
 *   1. Try IndexedDB (instant, zero network). If all 4 assets are there → done.
 *   2. Otherwise download from network, populate in-memory cache AND save to IDB.
 *
 * This guarantees the app works offline after any previous successful load,
 * regardless of browser cache state or service-worker lifecycle.
 */

import { loadFromIDB, saveToIDB, idbIsReady, clearIDB } from './idbAssetStore';

export interface PreloadedAssets {
  kmlText:           string | null;
  subGeoJSON:        GeoJSON.FeatureCollection | null;
  roadsGeoJSON:      GeoJSON.FeatureCollection | null;
  territoriosConfig: unknown | null;
}

const memCache: PreloadedAssets = {
  kmlText:           null,
  subGeoJSON:        null,
  roadsGeoJSON:      null,
  territoriosConfig: null,
};

let preloadPromise: Promise<PreloadedAssets> | null = null;

// ── Public: main entry-point called on app startup ───────────────────────────
export function preloadAllAssets(
  onProgress?: (percent: number, statusText: string) => void,
): Promise<PreloadedAssets> {
  if (preloadPromise) return preloadPromise;

  preloadPromise = (async () => {
    onProgress?.(5, 'Revisando datos almacenados...');

    // ── Step 1: Try IndexedDB first ──────────────────────────────────────────
    try {
      const ready = await idbIsReady();
      if (ready) {
        onProgress?.(40, 'Cargando desde almacenamiento local...');
        const { assets } = await loadFromIDB();
        Object.assign(memCache, assets);
        onProgress?.(100, 'Todo listo');
        return { ...memCache };
      }
    } catch (e) {
      console.warn('[preloader] IDB read failed, falling back to network:', e);
    }

    // ── Step 2: Download from network ────────────────────────────────────────
    onProgress?.(10, 'Iniciando descarga...');

    let completedCount = 0;
    const totalCount = 4;
    const updateProgress = (label: string) => {
      completedCount++;
      const percent = Math.min(Math.round(10 + (completedCount / totalCount) * 80), 90);
      onProgress?.(percent, label);
    };

    const fetchKml = fetch('/territorio.kml', { cache: 'no-store' })
      .then(async r => {
        if (!r.ok) throw new Error(`KML ${r.status}`);
        memCache.kmlText = await r.text();
        updateProgress('Sectores territoriales listos');
      })
      .catch(err => {
        console.warn('[preloader] KML failed:', err);
        updateProgress('Sectores territoriales listos');
      });

    const fetchSub = fetch('/subterritorios_simplified.geojson', { cache: 'no-store' })
      .then(async r => {
        if (!r.ok) throw new Error(`Subterritorios ${r.status}`);
        memCache.subGeoJSON = await r.json() as GeoJSON.FeatureCollection;
        updateProgress('Sub-territorios cargados');
      })
      .catch(async err => {
        console.warn('[preloader] Subterritorios failed, trying full:', err);
        try {
          const fallback = await fetch('/subterritorios.geojson', { cache: 'no-store' });
          if (fallback.ok) memCache.subGeoJSON = await fallback.json() as GeoJSON.FeatureCollection;
        } catch { /* ignore */ }
        updateProgress('Sub-territorios cargados');
      });

    const fetchRoads = fetch('/roads_clipped.geojson', { cache: 'no-store' })
      .then(async r => {
        if (!r.ok) throw new Error(`Roads ${r.status}`);
        memCache.roadsGeoJSON = await r.json() as GeoJSON.FeatureCollection;
        updateProgress('Red vial preparada');
      })
      .catch(err => {
        console.warn('[preloader] Roads failed:', err);
        updateProgress('Red vial preparada');
      });

    const fetchConfig = fetch('/territorios_config.json', { cache: 'no-store' })
      .then(async r => {
        if (!r.ok) throw new Error(`Config ${r.status}`);
        memCache.territoriosConfig = await r.json();
        updateProgress('Configuración lista');
      })
      .catch(err => {
        console.warn('[preloader] Config failed:', err);
        updateProgress('Configuración lista');
      });

    await Promise.allSettled([fetchKml, fetchSub, fetchRoads, fetchConfig]);

    // ── Step 3: Persist to IDB so next launch is instant + offline ───────────
    onProgress?.(92, 'Guardando para uso sin conexión...');
    try {
      await saveToIDB({
        kmlText:           memCache.kmlText,
        subGeoJSON:        memCache.subGeoJSON,
        roadsGeoJSON:      memCache.roadsGeoJSON,
        territoriosConfig: memCache.territoriosConfig,
      });
    } catch (e) {
      console.warn('[preloader] IDB save failed (private mode or quota):', e);
    }

    onProgress?.(100, 'Todo listo');
    return { ...memCache };
  })();

  return preloadPromise;
}

// ── Public: force a full re-download ignoring IDB ────────────────────────────
export async function forceRefreshAssets(
  onProgress?: (percent: number, statusText: string) => void,
): Promise<PreloadedAssets> {
  preloadPromise = null; // Reset so preloadAllAssets re-runs
  await clearIDB();
  return preloadAllAssets(onProgress);
}

// ── Public: read in-memory cache (after preload is done) ─────────────────────
export function getPreloadedAssets(): PreloadedAssets {
  return memCache;
}
