import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { ArrowUpDown, Car, Check, ChevronRight, Footprints, Navigation, Target, X, Bike, MapPin, BookMarked, Eye, Trash2, ChevronDown, Maximize2, ArrowUpRight, ArrowRight, CornerDownRight, ArrowUp, ArrowUpLeft, ArrowLeft, CornerDownLeft, Flag, RefreshCcw } from 'lucide-react';
import type { AppState } from '../hooks/useAppState';
import { fetchDirections, formatDistance, formatDuration, OfflineRoutingError, saveManualRoute } from '../services/routingService';
import { getAllRoutes, deleteRoute } from '../utils/idbAssetStore';
import type { CachedRoute } from '../utils/idbAssetStore';
import { searchPlaces } from '../services/locationService';
import type { DirectionsState, TravelMode } from '../types';

interface DirectionsPanelProps {
  state: AppState;
  onUpdateDirections: (patch: Partial<DirectionsState>) => void;
  onUpdateState: (patch: Partial<AppState>) => void;
}

type Suggestion = { display_name: string; lat: string; lon: string };

const MODE_LABELS: Record<TravelMode, string> = {
  car: 'Auto',
  foot: 'Caminando',
  bike: 'Bici',
};

const MODE_ICONS: Record<TravelMode, ReactElement> = {
  car: <Car size={16} />,
  foot: <Footprints size={16} />,
  bike: <Bike size={16} />,
};

// ── Maneuver Translation Helper ───────────────────────────────────────────────
function getManeuverInfo(maneuver: any): { icon: ReactElement, text: string } {
  const type = maneuver?.type || 'straight';
  const modifier = maneuver?.modifier || '';
  
  if (type === 'arrive') return { icon: <Flag size={14} />, text: 'Has llegado a tu destino' };
  if (type === 'depart') return { icon: <ArrowUp size={14} />, text: 'Dirígete hacia el punto de partida' };
  if (type === 'roundabout' || type === 'rotary') return { icon: <RefreshCcw size={14} />, text: 'Entra en la rotonda' };

  switch (modifier) {
    case 'uturn': return { icon: <ArrowUp size={14} style={{ transform: 'rotate(180deg)' }} />, text: 'Haz un cambio de sentido' };
    case 'sharp right': return { icon: <CornerDownRight size={14} />, text: 'Gira a la derecha pronunciadamente' };
    case 'right': return { icon: <ArrowRight size={14} />, text: 'Gira a la derecha' };
    case 'slight right': return { icon: <ArrowUpRight size={14} />, text: 'Gira ligeramente a la derecha' };
    case 'sharp left': return { icon: <CornerDownLeft size={14} />, text: 'Gira a la izquierda pronunciadamente' };
    case 'left': return { icon: <ArrowLeft size={14} />, text: 'Gira a la izquierda' };
    case 'slight left': return { icon: <ArrowUpLeft size={14} />, text: 'Gira ligeramente a la izquierda' };
    case 'straight':
    default:
      return { icon: <ArrowUp size={14} />, text: 'Sigue recto' };
  }
}

// ── Custom Apple-style Save Route Modal ──────────────────────────────────────
function SaveRouteModal({ onSave, onCancel, isSaving }: { onSave: (name: string) => void; onCancel: () => void; isSaving: boolean; }) {
  const [routeName, setRouteName] = useState('');
  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 400,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(12px)',
        padding: 24, pointerEvents: 'auto'
      }}
      onClick={onCancel}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: 'min(360px, 100%)', background: 'rgba(28,28,32,0.95)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 28,
          padding: 24, display: 'flex', flexDirection: 'column', gap: 16, boxShadow: '0 32px 80px rgba(0,0,0,0.6)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <div style={{ width: 52, height: 52, borderRadius: 16, background: 'linear-gradient(135deg,#3b82f6,#6366f1)', display: 'grid', placeItems: 'center' }}>
            <BookMarked size={24} color="#fff" />
          </div>
        </div>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 17, fontWeight: 800, color: '#FFF', marginBottom: 4 }}>Guardar ruta offline</div>
          <div style={{ fontSize: 13, color: '#A1A1AA', lineHeight: 1.5 }}>Ponle un nombre para encontrarla fácilmente cuando no tengas internet.</div>
        </div>
        <input
          autoFocus value={routeName} onChange={e => setRouteName(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && routeName.trim()) onSave(routeName.trim()); }}
          placeholder="Ej: Casa a la finca"
          style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.18)', borderRadius: 14, padding: '13px 16px', color: '#FFF', fontSize: 15, outline: 'none', width: '100%', boxSizing: 'border-box' }}
        />
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={onCancel} style={{ ...outlineBtn, flex: 1 }}>Cancelar</button>
          <button disabled={!routeName.trim() || isSaving} onClick={() => { if (routeName.trim()) onSave(routeName.trim()); }} style={{ ...primaryBtn, flex: 1, opacity: !routeName.trim() || isSaving ? 0.45 : 1 }}>
            {isSaving ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Main Panel ───────────────────────────────────────────────────────────────
export default function DirectionsPanel({ state, onUpdateDirections, onUpdateState }: DirectionsPanelProps) {
  const dir = state.directions;
  const [originInput, setOriginInput] = useState(dir.originText || 'Mi ubicación');
  const [destInput, setDestInput] = useState(dir.destText || '');
  const [originSuggestions, setOriginSuggestions] = useState<Suggestion[]>([]);
  const [destSuggestions, setDestSuggestions] = useState<Suggestion[]>([]);
  const [savedRoutes, setSavedRoutes] = useState<CachedRoute<any>[]>([]);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => { void loadSavedRoutes(); }, []);
  useEffect(() => { setOriginInput(dir.originText || 'Mi ubicación'); }, [dir.originText]);
  useEffect(() => { setDestInput(dir.destText || ''); }, [dir.destText]);

  async function loadSavedRoutes() {
    try { setSavedRoutes(await getAllRoutes()); } catch { /* ignore */ }
  }

  if (!dir.isOpen) return null;

  async function searchPlace(query: string, type: 'origin' | 'dest') {
    const trimmed = query.trim();
    if (trimmed.length < 2) { type === 'origin' ? setOriginSuggestions([]) : setDestSuggestions([]); return; }
    try {
      const data = await searchPlaces(trimmed, 4);
      type === 'origin' ? setOriginSuggestions(data) : setDestSuggestions(data);
    } catch {
      type === 'origin' ? setOriginSuggestions([]) : setDestSuggestions([]);
    }
  }

  async function calculateRoutes(orig: [number, number], dest: [number, number], mode: TravelMode) {
    setRouteError(null);
    onUpdateDirections({ isLoading: true });
    try {
      const routes = await fetchDirections(orig, dest, mode);
      onUpdateDirections({ routes, selectedRouteIdx: 0, isLoading: false, mode, isMinimized: true });
      window._renderRouteOnMap?.(routes, 0, orig, dest);
    } catch (err) {
      onUpdateDirections({ isLoading: false, routes: [] });
      if (err instanceof OfflineRoutingError) setRouteError(err.message);
      else setRouteError('No se pudo calcular la ruta. Verifica tu conexión.');
    }
  }

  async function handleConfirmSave(name: string) {
    if (!dir.originCoords || !dir.destCoords) return;
    setIsSaving(true);
    try {
      await saveManualRoute(dir.originCoords, dir.destCoords, dir.mode, name);
      await loadSavedRoutes();
      setShowSaveModal(false);
    } catch (err: any) { alert(err.message || 'Error al guardar la ruta.'); } finally { setIsSaving(false); }
  }

  async function handleDeleteRoute(key: string, e: React.MouseEvent) {
    e.stopPropagation();
    if (!confirm('¿Eliminar esta ruta guardada?')) return;
    await deleteRoute(key);
    await loadSavedRoutes();
  }

  function pickFromMap() {
    onUpdateState({ pickingOrigin: true });
    window._startPickOrigin?.((coords, name) => {
      setOriginInput(name);
      onUpdateDirections({ originText: name, originCoords: coords });
      onUpdateState({ pickingOrigin: false });
      if (dir.destCoords) void calculateRoutes(coords, dir.destCoords, dir.mode);
    });
  }

  function pickDestFromMap() {
    onUpdateState({ pickingDest: true });
    window._startPickOrigin?.((coords, name) => {
      setDestInput(name);
      onUpdateDirections({ destText: name, destCoords: coords });
      onUpdateState({ pickingDest: false });
      if (dir.originCoords) void calculateRoutes(dir.originCoords, coords, dir.mode);
    });
  }

  function useGPS() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(pos => {
      const coords: [number, number] = [pos.coords.longitude, pos.coords.latitude];
      const name = 'Mi ubicación';
      setOriginInput(name);
      onUpdateDirections({ originText: name, originCoords: coords });
      if (dir.destCoords) void calculateRoutes(coords, dir.destCoords, dir.mode);
    });
  }

  function selectPlace(r: Suggestion, type: 'origin' | 'dest') {
    const coords: [number, number] = [parseFloat(r.lon), parseFloat(r.lat)];
    const shortName = r.display_name.split(',')[0]?.trim() || r.display_name;
    if (type === 'origin') {
      setOriginInput(shortName); setOriginSuggestions([]); onUpdateDirections({ originText: shortName, originCoords: coords });
      if (dir.destCoords) void calculateRoutes(coords, dir.destCoords, dir.mode);
    } else {
      setDestInput(shortName); setDestSuggestions([]); onUpdateDirections({ destText: shortName, destCoords: coords });
      if (dir.originCoords) void calculateRoutes(dir.originCoords, coords, dir.mode);
    }
  }

  function handleSwap() {
    const nextOrigin = destInput, nextDest = originInput;
    const originCoords = dir.destCoords, destCoords = dir.originCoords;
    setOriginInput(nextOrigin); setDestInput(nextDest);
    onUpdateDirections({ originText: nextOrigin, originCoords, destText: nextDest, destCoords });
    if (originCoords && destCoords) void calculateRoutes(originCoords, destCoords, dir.mode);
  }

  function selectRoute(idx: number) {
    onUpdateDirections({ selectedRouteIdx: idx });
    if (dir.originCoords && dir.destCoords) window._renderRouteOnMap?.(dir.routes, idx, dir.originCoords, dir.destCoords);
  }

  function closeDirections() {
    onUpdateDirections({ isOpen: false, isNavigating: false, isMinimized: false, routes: [] });
    window._clearRouteFromMap?.();
    onUpdateState({ pickingOrigin: false, pickingDest: false });
    window._stopPickOrigin?.();
  }

  function toggleMinimize() {
    onUpdateDirections({ isMinimized: !dir.isMinimized });
  }

  function startNavigation() {
    if (dir.originCoords && dir.destCoords) {
      window._renderRouteOnMap?.(dir.routes, dir.selectedRouteIdx, dir.originCoords, dir.destCoords);
      onUpdateDirections({ isNavigating: true, isOpen: true, isMinimized: true });
      window._startRealtimeTracking?.();
    }
  }

  const activeRoute = dir.routes[dir.selectedRouteIdx];

  // If picking origin or dest, we might show a small floating hint so the user knows what to do
  const isPickingOnMap = state.pickingOrigin || state.pickingDest;

  return (
    <>
      <style>{`
        /* Desktop: right-aligned floating panel */
        @media (min-width: 1024px) {
          .directions-panel-container {
            position: fixed;
            top: 12px;
            bottom: 12px;
            right: 12px;
            width: 380px;
            border-radius: 24px;
            z-index: 240;
          }
          .directions-minimized-floating {
            top: 16px;
            right: 16px;
          }
        }
        
        /* Mobile: bottom sheet */
        @media (max-width: 1023px) {
          .directions-panel-container {
            position: fixed;
            bottom: 0;
            left: 0;
            right: 0;
            width: 100%;
            max-height: 85vh;
            border-radius: 28px 28px 0 0;
            border-bottom: none !important;
            z-index: 240;
          }
          .directions-minimized-floating {
            bottom: 24px;
            left: 50%;
            transform: translateX(-50%);
          }
        }
      `}</style>

      {showSaveModal && <SaveRouteModal onSave={handleConfirmSave} onCancel={() => setShowSaveModal(false)} isSaving={isSaving} />}

      {isPickingOnMap ? (
        <div style={{ position: 'fixed', top: 80, left: '50%', transform: 'translateX(-50%)', zIndex: 240, pointerEvents: 'auto', background: 'rgba(24,24,27,0.95)', border: '1px solid #3F3F46', borderRadius: 999, padding: '10px 20px', color: '#FFF', fontSize: 14, fontWeight: 700, boxShadow: '0 8px 32px rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', gap: 10, width: 'max-content', maxWidth: '90vw' }}>
          <MapPin size={18} color="#818cf8" />
          Toca cualquier punto del mapa
        </div>
      ) : dir.isMinimized && activeRoute ? (
        /* ── Minimized Pill ── */
        <div className="directions-minimized-floating" style={{ 
          position: 'fixed', zIndex: 250, pointerEvents: 'auto', 
          background: 'rgba(24,24,27,0.95)', backdropFilter: 'blur(16px)', 
          border: '1px solid #3F3F46', borderRadius: 999, 
          padding: '8px 8px 8px 20px', display: 'flex', alignItems: 'center', gap: 16, 
          boxShadow: '0 12px 40px rgba(0,0,0,0.5)' 
        }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 800, color: '#FFF' }}>{formatDistance(activeRoute.distance)} · {formatDuration(activeRoute.duration)}</div>
            <div style={{ fontSize: 11, color: '#A1A1AA' }}>Ruta calculada</div>
          </div>
          <button onClick={toggleMinimize} style={{ ...iconBtn, background: 'linear-gradient(135deg,#3b82f6,#6366f1)', border: 'none' }} title="Expandir">
            <Maximize2 size={16} color="#FFF" />
          </button>
        </div>
      ) : (
        /* ── Main Expanded Panel ── */
        <div
          className="directions-panel-container"
            style={{
              pointerEvents: 'auto',
              background: '#18181B',
              border: '1px solid #27272A',
              boxShadow: '0 24px 80px rgba(0,0,0,0.6)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              color: '#FFFFFF',
            }}
          >
            {/* Header */}
            <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 16px 12px', gap: 12, borderBottom: '1px solid #27272A', flexShrink: 0 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 16, fontWeight: 800, lineHeight: 1.1 }}>Cómo llegar</div>
                <div style={{ fontSize: 12, color: '#A1A1AA', marginTop: 2 }}>Rutas, modos y navegación</div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {activeRoute && (
                  <button onClick={toggleMinimize} style={{ ...iconBtn }} title="Minimizar panel">
                    <ChevronDown size={18} />
                  </button>
                )}
                <button onClick={closeDirections} style={{ ...iconBtn }} title="Cerrar y limpiar ruta">
                  <X size={18} />
                </button>
              </div>
            </header>

            <div style={{ padding: '12px 14px 14px', display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto', flex: 1 }}>

              {/* ── Origin / Dest Inputs ── */}
              <div style={{ background: '#09090B', border: '1px solid #27272A', borderRadius: 18, padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 10, color: '#A1A1AA', fontWeight: 700, marginBottom: 6, paddingLeft: 2 }}>ORIGEN</div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      value={originInput}
                      onChange={e => { setOriginInput(e.target.value); void searchPlace(e.target.value, 'origin'); }}
                      placeholder="Escribe un origen"
                      style={inputStyle}
                    />
                    <button onClick={useGPS} style={{ ...miniButtonStyle, background: '#3b82f620', color: '#60a5fa', borderColor: '#3b82f640' }} title="Usar mi ubicación GPS">
                      <Target size={16} />
                    </button>
                    <button onClick={pickFromMap} style={{ ...miniButtonStyle }} title="Elegir tocando en el mapa">
                      <MapPin size={16} />
                    </button>
                  </div>
                  {/* Quick salida chips */}
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                    {[
                      { name: 'Hermana Rosita', short: '🏠 Rosita', color: '#f472b6', coords: [-73.04020817769832, 6.927728386098536] as [number, number] },
                      { name: 'Salón del Reino', short: '🏛️ Salón', color: '#60a5fa', coords: [-73.03160662220827, 6.905360391287388] as [number, number] },
                      { name: 'Parador de Acuarela', short: '🎨 Acuarela', color: '#34d399', coords: [-73.06223894977727, 6.856885309250927] as [number, number] },
                    ].map(pt => (
                      <button
                        key={pt.name}
                        onClick={() => {
                          setOriginInput(pt.name);
                          onUpdateDirections({ originText: pt.name, originCoords: pt.coords });
                          if (dir.destCoords) void calculateRoutes(pt.coords, dir.destCoords, dir.mode);
                        }}
                        style={{ padding: '5px 10px', borderRadius: 999, border: `1px solid ${pt.color}55`, background: `${pt.color}18`, color: pt.color, fontSize: 11, fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap', transition: 'all 0.15s' }}
                        title={`Usar ${pt.name} como origen`}
                      >
                        {pt.short}
                      </button>
                    ))}
                  </div>

                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ flex: 1, height: 1, background: '#27272A' }} />
                  <button onClick={handleSwap} style={{ ...miniButtonStyle, width: 32, height: 32, borderRadius: 10 }} title="Intercambiar">
                    <ArrowUpDown size={14} />
                  </button>
                  <div style={{ flex: 1, height: 1, background: '#27272A' }} />
                </div>

                <div>
                  <div style={{ fontSize: 10, color: '#A1A1AA', fontWeight: 700, marginBottom: 6, paddingLeft: 2 }}>DESTINO</div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      value={destInput}
                      onChange={e => { setDestInput(e.target.value); void searchPlace(e.target.value, 'dest'); }}
                      placeholder="Escribe un destino"
                      style={inputStyle}
                    />
                    <button onClick={pickDestFromMap} style={{ ...miniButtonStyle }} title="Elegir tocando en el mapa">
                      <MapPin size={16} />
                    </button>
                  </div>
                </div>

                <button
                  onClick={() => void calculateRoutes(dir.originCoords || [0, 0], dir.destCoords || [0, 0], dir.mode)}
                  disabled={!dir.originCoords || !dir.destCoords}
                  style={{ ...primaryBtn, opacity: dir.originCoords && dir.destCoords ? 1 : 0.45 }}
                >
                  {dir.isLoading ? 'Calculando…' : 'Calcular rutas'}
                </button>
              </div>

              {/* ── Travel mode pills ── */}
              <div style={{ display: 'flex', gap: 8 }}>
                {(Object.keys(MODE_LABELS) as TravelMode[]).map(mode => {
                  const active = dir.mode === mode;
                  return (
                    <button
                      key={mode}
                      onClick={() => dir.originCoords && dir.destCoords ? calculateRoutes(dir.originCoords, dir.destCoords, mode) : onUpdateDirections({ mode })}
                      style={{ ...modeButtonStyle, background: active ? '#FFF' : '#27272A', color: active ? '#000' : '#FFF', borderColor: active ? '#FFF' : '#3F3F46' }}
                    >
                      {MODE_ICONS[mode]}
                      <span>{MODE_LABELS[mode]}</span>
                    </button>
                  );
                })}
              </div>

              {/* ── Suggestions ── */}
              {originSuggestions.length > 0 && <SuggestionList title="Sugerencias de origen" items={originSuggestions} onPick={r => selectPlace(r, 'origin')} />}
              {destSuggestions.length > 0 && <SuggestionList title="Sugerencias de destino" items={destSuggestions} onPick={r => selectPlace(r, 'dest')} />}

              {/* ── Error ── */}
              {routeError && (
                <div style={{ background: '#ef444415', border: '1px solid #ef444435', borderRadius: 14, padding: '12px 14px', color: '#fca5a5', fontSize: 13, display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                  <span style={{ fontSize: 15, marginTop: -1 }}>⚠️</span>
                  <span style={{ lineHeight: 1.5 }}>{routeError}</span>
                </div>
              )}

              {/* ── Active Route result ── */}
              {activeRoute ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ background: 'linear-gradient(135deg,rgba(59,130,246,0.15),rgba(99,102,241,0.15))', border: '1px solid rgba(99,102,241,0.25)', borderRadius: 18, padding: '14px 16px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <div style={{ fontSize: 22, fontWeight: 900 }}>{formatDistance(activeRoute.distance)}</div>
                      <div style={{ fontSize: 13, color: '#93C5FD', fontWeight: 700 }}>{formatDuration(activeRoute.duration)}</div>
                    </div>
                    <div style={{ fontSize: 12, color: '#A1A1AA' }}>{activeRoute.summary}</div>
                  </div>

                  {dir.routes.length > 1 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {dir.routes.map((route, idx) => {
                        const active = idx === dir.selectedRouteIdx;
                        return (
                          <button
                            key={`${route.summary}-${idx}`}
                            onClick={() => selectRoute(idx)}
                            style={{
                              textAlign: 'left', borderRadius: 14, border: `1px solid ${active ? '#6366f1' : '#27272A'}`,
                              background: active ? 'rgba(99,102,241,0.15)' : '#18181B', color: '#FFF', padding: '10px 14px',
                              display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
                            }}
                          >
                            <div>
                              <div style={{ fontWeight: 700, fontSize: 13 }}>{route.summary || `Ruta ${idx + 1}`}</div>
                              <div style={{ fontSize: 11, color: '#A1A1AA', marginTop: 2 }}>{formatDistance(route.distance)} · {formatDuration(route.duration)}</div>
                            </div>
                            {active ? <Check size={16} color="#818cf8" /> : <ChevronRight size={16} color="#52525B" />}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 8 }}>
                    <button onClick={toggleMinimize} style={{ ...outlineBtn, flex: 1, gap: 6 }}>
                      <Eye size={15} />
                      <span>Ver mapa</span>
                    </button>
                    <button onClick={startNavigation} style={{ ...primaryBtn, flex: 1, gap: 6 }}>
                      <Navigation size={15} />
                      <span>Navegar</span>
                    </button>
                  </div>

                  <div style={{ background: '#09090B', border: '1px solid #27272A', borderRadius: 16, padding: '6px 4px', maxHeight: '40vh', overflowY: 'auto' }}>
                    {activeRoute.steps.map((step, idx) => {
                      const mInfo = getManeuverInfo(step.maneuver);
                      const stepName = step.name ? `por ${step.name}` : '';
                      return (
                        <div key={`${step.name}-${idx}`} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '10px 12px', borderTop: idx === 0 ? 'none' : '1px solid #1E1E22' }}>
                          <div style={{ width: 28, height: 28, borderRadius: 8, background: '#27272A', display: 'grid', placeItems: 'center', flexShrink: 0, marginTop: 1, color: '#A1A1AA' }}>
                            {mInfo.icon}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 700 }}>{mInfo.text} {stepName}</div>
                            <div style={{ fontSize: 11, color: '#A1A1AA', marginTop: 2 }}>{formatDistance(step.distance)} · {formatDuration(step.duration)}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <button onClick={() => setShowSaveModal(true)} style={{ ...ghostBtn, gap: 8 }}>
                    <BookMarked size={15} color="#818cf8" />
                    <span>Guardar ruta para uso offline</span>
                  </button>
                </div>
              ) : (
                /* ── No active route: show saved routes ── */
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div style={{ background: '#09090B', border: '1px solid #27272A', borderRadius: 16, padding: '14px 16px', color: '#71717A', fontSize: 13, lineHeight: 1.6 }}>
                    Ingresa un origen y destino para calcular una ruta. También puedes cargar una de tus rutas guardadas aquí abajo.
                  </div>
                  {savedRoutes.length > 0 && (
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                        <BookMarked size={14} color="#818cf8" />
                        <span style={{ fontSize: 12, fontWeight: 800, color: '#A1A1AA', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Rutas Guardadas</span>
                        <span style={{ fontSize: 11, color: '#52525B', marginLeft: 'auto' }}>{savedRoutes.length}/25</span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {savedRoutes.map(rt => (
                          <div key={rt.key} style={{ background: 'linear-gradient(135deg,rgba(99,102,241,0.08),rgba(59,130,246,0.05))', border: '1px solid rgba(99,102,241,0.2)', borderRadius: 16, overflow: 'hidden' }}>
                            <button
                              onClick={() => {
                                setOriginInput(rt.originCoords.join(', ')); setDestInput(rt.destCoords.join(', '));
                                onUpdateDirections({ originCoords: rt.originCoords, destCoords: rt.destCoords, mode: rt.mode as TravelMode });
                                void calculateRoutes(rt.originCoords, rt.destCoords, rt.mode as TravelMode);
                              }}
                              style={{ width: '100%', textAlign: 'left', padding: '13px 14px 10px', display: 'flex', alignItems: 'flex-start', gap: 12 }}
                            >
                              <div style={{ width: 36, height: 36, borderRadius: 10, background: 'rgba(99,102,241,0.25)', display: 'grid', placeItems: 'center', flexShrink: 0, marginTop: 1 }}>
                                {rt.mode === 'car' ? <Car size={16} color="#818cf8" /> : rt.mode === 'bike' ? <Bike size={16} color="#818cf8" /> : <Footprints size={16} color="#818cf8" />}
                              </div>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: 14, fontWeight: 800, color: '#FFF' }}>{rt.name}</div>
                                <div style={{ fontSize: 11, color: '#818cf8', marginTop: 3 }}>{MODE_LABELS[rt.mode as TravelMode]} · Guardada offline</div>
                              </div>
                            </button>
                            <div style={{ borderTop: '1px solid rgba(99,102,241,0.15)', display: 'flex', padding: '6px 10px', justifyContent: 'flex-end' }}>
                              <button onClick={e => handleDeleteRoute(rt.key, e)} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 8, background: 'rgba(239,68,68,0.1)', color: '#f87171', fontSize: 11, fontWeight: 700 }}>
                                <Trash2 size={12} /> Eliminar
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
      )}
    </>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────
function SuggestionList({ title, items, onPick }: { title: string; items: Suggestion[]; onPick: (item: Suggestion) => void }) {
  return (
    <div style={{ display: 'grid', gap: 8, background: '#09090B', border: '1px solid #27272A', borderRadius: 18, padding: 12 }}>
      <div style={{ fontSize: 10, color: '#A1A1AA', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{title}</div>
      {items.map(item => {
        const label = item.display_name.split(',').slice(0, 2).join(',').trim();
        return (
          <button key={`${item.display_name}-${item.lat}-${item.lon}`} onClick={() => onPick(item)} style={{ textAlign: 'left', borderRadius: 12, border: '1px solid #27272A', background: '#18181B', color: '#FFF', padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 10 }}>
            <MapPin size={13} color="#A1A1AA" style={{ flexShrink: 0 }} />
            <div>
              <div style={{ fontSize: 13, fontWeight: 700 }}>{label}</div>
              <div style={{ fontSize: 11, color: '#71717A', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 280 }}>{item.display_name}</div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

// ── Style tokens ─────────────────────────────────────────────────────────────
const inputStyle: React.CSSProperties = { flex: 1, borderRadius: 12, border: '1px solid #3F3F46', background: '#18181B', color: '#FFF', padding: '11px 13px', fontSize: 14, outline: 'none', minWidth: 0, };
const miniButtonStyle: React.CSSProperties = { width: 42, height: 42, borderRadius: 12, border: '1px solid #3F3F46', background: '#27272A', color: '#FFF', display: 'grid', placeItems: 'center', flexShrink: 0, };
const primaryBtn: React.CSSProperties = { minHeight: 44, borderRadius: 14, border: 'none', background: 'linear-gradient(135deg,#3b82f6,#6366f1)', color: '#FFF', fontSize: 14, fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, boxShadow: '0 4px 18px rgba(99,102,241,0.35)', };
const outlineBtn: React.CSSProperties = { minHeight: 44, borderRadius: 14, border: '1px solid #3F3F46', background: '#27272A', color: '#FFF', fontSize: 13, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, };
const ghostBtn: React.CSSProperties = { minHeight: 42, borderRadius: 14, border: '1px solid rgba(99,102,241,0.25)', background: 'rgba(99,102,241,0.08)', color: '#A5B4FC', fontSize: 13, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, width: '100%', };
const iconBtn: React.CSSProperties = { width: 36, height: 36, borderRadius: 999, border: '1px solid #3F3F46', background: '#27272A', color: '#FFF', display: 'grid', placeItems: 'center', cursor: 'pointer' };
const modeButtonStyle: React.CSSProperties = { flex: '1 1 0', minWidth: 0, minHeight: 40, borderRadius: 14, border: '1px solid', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 13, fontWeight: 800, };
