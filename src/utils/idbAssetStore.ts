/**
 * idbAssetStore.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Persistent offline storage for critical map assets using IndexedDB.
 * Assets are stored as raw strings/blobs so they survive browser cache clears,
 * service-worker updates and hard reloads.
 *
 * Stored keys:
 *   - 'kml'      → territorio.kml text
 *   - 'sub'      → subterritorios_simplified.geojson JSON
 *   - 'roads'    → roads_clipped.geojson JSON
 *   - 'config'   → territorios_config.json JSON
 *   - 'meta'     → { savedAt: number, version: string }
 */

const DB_NAME    = 'la-mesa-assets';
const DB_VERSION = 2;              // bumped: adds 'routes' store
const STORE_NAME = 'assets';
const ROUTES_STORE = 'routes';
const APP_VERSION = '1.1'; // Bump this to force a re-download after a data update

// Max routes to keep in IDB moved to route caching section

export interface AssetMeta {
  savedAt: number;
  version: string;
}

// ── Open (or create) the IndexedDB database ──────────────────────────────────
let _db: IDBDatabase | null = null;

function openDB(): Promise<IDBDatabase> {
  if (_db) return Promise.resolve(_db);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
      if (!db.objectStoreNames.contains(ROUTES_STORE)) {
        const store = db.createObjectStore(ROUTES_STORE, { keyPath: 'key' });
        store.createIndex('savedAt', 'savedAt', { unique: false });
      }
    };
    req.onsuccess = () => { _db = req.result; resolve(req.result); };
    req.onerror   = () => reject(req.error);
  });
}

// ── Low-level get/set ────────────────────────────────────────────────────────
function idbGet<T>(key: string): Promise<T | undefined> {
  return openDB().then(db => new Promise((resolve, reject) => {
    const tx  = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror   = () => reject(req.error);
  }));
}

function idbSet(key: string, value: unknown): Promise<void> {
  return openDB().then(db => new Promise((resolve, reject) => {
    const tx  = db.transaction(STORE_NAME, 'readwrite');
    const req = tx.objectStore(STORE_NAME).put(value, key);
    req.onsuccess = () => resolve();
    req.onerror   = () => reject(req.error);
  }));
}

// ── Public API ───────────────────────────────────────────────────────────────

export interface StoredAssets {
  kmlText:           string | null;
  subGeoJSON:        GeoJSON.FeatureCollection | null;
  roadsGeoJSON:      GeoJSON.FeatureCollection | null;
  territoriosConfig: unknown | null;
}

/**
 * Returns all stored assets and their metadata.
 * Any missing key comes back as null.
 */
export async function loadFromIDB(): Promise<{ assets: StoredAssets; meta: AssetMeta | null }> {
  const [kmlText, subGeoJSON, roadsGeoJSON, territoriosConfig, meta] = await Promise.all([
    idbGet<string>('kml'),
    idbGet<GeoJSON.FeatureCollection>('sub'),
    idbGet<GeoJSON.FeatureCollection>('roads'),
    idbGet<unknown>('config'),
    idbGet<AssetMeta>('meta'),
  ]);

  return {
    assets: {
      kmlText:           kmlText           ?? null,
      subGeoJSON:        subGeoJSON        ?? null,
      roadsGeoJSON:      roadsGeoJSON      ?? null,
      territoriosConfig: territoriosConfig ?? null,
    },
    meta: meta ?? null,
  };
}

/**
 * Persists all assets and stamps a metadata record.
 */
export async function saveToIDB(assets: StoredAssets): Promise<void> {
  const meta: AssetMeta = { savedAt: Date.now(), version: APP_VERSION };
  await Promise.all([
    assets.kmlText           != null ? idbSet('kml',    assets.kmlText)           : Promise.resolve(),
    assets.subGeoJSON        != null ? idbSet('sub',    assets.subGeoJSON)        : Promise.resolve(),
    assets.roadsGeoJSON      != null ? idbSet('roads',  assets.roadsGeoJSON)      : Promise.resolve(),
    assets.territoriosConfig != null ? idbSet('config', assets.territoriosConfig) : Promise.resolve(),
    idbSet('meta', meta),
  ]);
}

/**
 * Returns true if the IDB store has a complete, up-to-date copy of all assets.
 */
export async function idbIsReady(): Promise<boolean> {
  const { assets, meta } = await loadFromIDB();
  if (!meta || meta.version !== APP_VERSION) return false;
  return (
    assets.kmlText           != null &&
    assets.subGeoJSON        != null &&
    assets.roadsGeoJSON      != null &&
    assets.territoriosConfig != null
  );
}

/**
 * Clears all stored assets (useful for a manual "force refresh").
 * Keeps the routes store intact — routes persist across data updates.
 */
export async function clearIDB(): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx  = db.transaction(STORE_NAME, 'readwrite');
    const req = tx.objectStore(STORE_NAME).clear();
    req.onsuccess = () => resolve();
    req.onerror   = () => reject(req.error);
  });
}

// ── Route caching ─────────────────────────────────────────────────────────────

// Maximum manual routes allowed
const MAX_CACHED_ROUTES = 25;

export interface CachedRoute<T> {
  key: string;
  savedAt: number;
  data: T;
  // Metadatos para mostrar en UI de "rutas guardadas"
  name: string;
  originCoords: [number, number];
  destCoords: [number, number];
  mode: string;
}

/**
 * Retrieves a previously cached route response from IDB.
 */
export async function getRoute<T>(key: string): Promise<T | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx  = db.transaction(ROUTES_STORE, 'readonly');
    const req = tx.objectStore(ROUTES_STORE).get(key);
    req.onsuccess = () => {
      const entry = req.result as CachedRoute<T> | undefined;
      resolve(entry ? entry.data : null);
    };
    req.onerror = () => reject(req.error);
  });
}

/**
 * Returns all saved routes (metadatos) for the UI list.
 */
export async function getAllRoutes<T>(): Promise<CachedRoute<T>[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ROUTES_STORE, 'readonly');
    const req = tx.objectStore(ROUTES_STORE).getAll();
    req.onsuccess = () => resolve((req.result as CachedRoute<T>[]).sort((a, b) => b.savedAt - a.savedAt));
    req.onerror = () => reject(req.error);
  });
}

/**
 * Saves a manual route to IDB and prunes oldest if over 25 limit.
 */
export async function saveRoute<T>(key: string, name: string, origin: [number, number], dest: [number, number], mode: string, data: T): Promise<void> {
  const db = await openDB();
  const entry: CachedRoute<T> = { 
    key, 
    savedAt: Date.now(), 
    name,
    originCoords: origin,
    destCoords: dest,
    mode,
    data 
  };

  await new Promise<void>((resolve, reject) => {
    const tx  = db.transaction(ROUTES_STORE, 'readwrite');
    const req = tx.objectStore(ROUTES_STORE).put(entry);
    req.onsuccess = () => resolve();
    req.onerror   = () => reject(req.error);
  });

  // Prune if > 25
  pruneRoutes(db).catch(() => {});
}

/**
 * Deletes a route by key.
 */
export async function deleteRoute(key: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ROUTES_STORE, 'readwrite');
    const req = tx.objectStore(ROUTES_STORE).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function pruneRoutes(db: IDBDatabase): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx    = db.transaction(ROUTES_STORE, 'readwrite');
    const store = tx.objectStore(ROUTES_STORE);
    const countReq = store.count();
    countReq.onsuccess = () => {
      const count = countReq.result;
      if (count <= MAX_CACHED_ROUTES) { resolve(); return; }
      // Open a cursor ordered by savedAt ASC and delete the oldest entries
      const toDelete = count - MAX_CACHED_ROUTES;
      let deleted = 0;
      const idx = store.index('savedAt');
      const cursorReq = idx.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor || deleted >= toDelete) { resolve(); return; }
        cursor.delete();
        deleted++;
        cursor.continue();
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    };
    countReq.onerror = () => reject(countReq.error);
  });
}
