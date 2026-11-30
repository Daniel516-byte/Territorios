import type { TravelMode, RouteOption, RouteStep } from '../types';
import { getRoute, saveRoute } from '../utils/idbAssetStore';

const OSRM_PROFILES: Record<TravelMode, string> = {
  car: 'driving',
  foot: 'walking',
  bike: 'biking',
};

// Round coords to ~11m precision for cache key grouping
function round(v: number) { return v.toFixed(4); }

function buildCacheKey(
  origin: [number, number],
  destination: [number, number],
  mode: TravelMode,
): string {
  return `osrm:${mode}:${round(origin[0])},${round(origin[1])}:${round(destination[0])},${round(destination[1])}`;
}

function parseRoutes(data: any): RouteOption[] {
  if (!data?.routes?.length) return [];

  return data.routes.map((r: any, idx: number): RouteOption => {
    const steps: RouteStep[] = (r.legs?.[0]?.steps || []).map((s: any): RouteStep => ({
      distance: s.distance || 0,
      duration: s.duration || 0,
      name: s.name || (idx === 0 ? 'Vía principal' : 'Vía alternativa'),
      maneuver: {
        type: s.maneuver?.type || 'straight',
        modifier: s.maneuver?.modifier || '',
        location: s.maneuver?.location || [0, 0],
      },
      geometry: s.geometry || { type: 'LineString', coordinates: [] },
    }));

    const mainRoad =
      r.legs?.[0]?.summary ||
      steps.find((st) => st.name)?.name ||
      `Ruta ${idx + 1}`;

    return {
      distance: r.distance || 0,
      duration: r.duration || 0,
      geometry: r.geometry || { type: 'LineString', coordinates: [] },
      steps,
      summary: mainRoad,
    };
  });
}

// Realistic average speeds by mode (m/s)
const MODE_SPEEDS_MS: Record<TravelMode, number> = {
  car:  40 / 3.6,   // ~40 km/h on mountain roads
  bike: 12 / 3.6,   // ~12 km/h
  foot:  4 / 3.6,   //  ~4 km/h walking
};

function adjustDurationForMode(routes: RouteOption[], mode: TravelMode): RouteOption[] {
  if (mode === 'car') return routes; // OSRM driving profile is accurate
  const speedMs = MODE_SPEEDS_MS[mode];
  return routes.map(route => ({
    ...route,
    duration: route.distance / speedMs,
    steps: route.steps.map(step => ({
      ...step,
      duration: step.distance / speedMs,
    })),
  }));
}

export async function fetchDirections(
  origin: [number, number],
  destination: [number, number],
  mode: TravelMode = 'car',
): Promise<RouteOption[]> {
  const profile = OSRM_PROFILES[mode] || 'driving';
  const key     = buildCacheKey(origin, destination, mode);

  // For non-car modes, also try the specific OSRM profile first,
  // but fall back to the driving geometry with adjusted speed.
  const profileUrl  = `https://router.project-osrm.org/route/v1/${profile}/${origin[0]},${origin[1]};${destination[0]},${destination[1]}?overview=full&geometries=geojson&steps=true&alternatives=true`;
  const drivingUrl  = `https://router.project-osrm.org/route/v1/driving/${origin[0]},${origin[1]};${destination[0]},${destination[1]}?overview=full&geometries=geojson&steps=true&alternatives=true`;

  // ── 1. Try network ──────────────────────────────────────────────────────
  try {
    // Try the mode-specific profile first
    let data: any = null;
    try {
      const res = await fetch(profileUrl, { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        // OSRM returns code "Ok" on success
        if (json?.code === 'Ok' && json?.routes?.length) {
          data = json;
        }
      }
    } catch { /* profile may not exist on public server */ }

    // If profile-specific failed (walking/biking not available), use driving geometry
    // but recalculate times based on realistic speeds
    if (!data && mode !== 'car') {
      const res = await fetch(drivingUrl, { cache: 'no-store' });
      if (!res.ok) throw new Error(`OSRM ${res.status}`);
      data = await res.json();
    } else if (!data) {
      throw new Error('OSRM returned no routes');
    }

    const parsed = parseRoutes(data);
    return adjustDurationForMode(parsed, mode);
  } catch (networkErr) {
    // ── 2. Network failed → try IDB cache ───────────────────────────────
    try {
      const cached = await getRoute<any>(key);
      if (cached) {
        console.info('[routing] Offline – serving cached route');
        return adjustDurationForMode(parseRoutes(cached), mode);
      }
    } catch (idbErr) {
      console.warn('[routing] IDB read failed:', idbErr);
    }

    // ── 3. Nothing in cache → throw a descriptive offline error ─────────
    throw new OfflineRoutingError(
      'Sin conexión y esta ruta no está guardada. Conéctate y usa el botón "Guardar" para tenerla offline.',
    );
  }
}

export async function saveManualRoute(
  origin: [number, number],
  destination: [number, number],
  mode: TravelMode,
  name: string
): Promise<void> {
  // To save a route, we fetch it first (this assumes the user is online when they hit 'Save')
  const profile = OSRM_PROFILES[mode] || 'driving';
  const key     = buildCacheKey(origin, destination, mode);
  const url     = `https://router.project-osrm.org/route/v1/${profile}/${origin[0]},${origin[1]};${destination[0]},${destination[1]}?overview=full&geometries=geojson&steps=true&alternatives=true`;
  
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error('No se pudo descargar la ruta para guardarla.');
  const data = await res.json();
  
  await saveRoute(key, name, origin, destination, mode, data);
}

/** Thrown when offline and the route has never been cached. */
export class OfflineRoutingError extends Error {
  readonly isOffline = true;
  constructor(message: string) {
    super(message);
    this.name = 'OfflineRoutingError';
  }
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatDuration(seconds: number): string {
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} min`;
  const hours    = Math.floor(mins / 60);
  const remMins  = mins % 60;
  return `${hours} h ${remMins} min`;
}
