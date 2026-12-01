import { useState, useEffect, useRef, useCallback } from 'react';
import { Search, MapPin, Compass, Navigation, Moon, Sun, Globe, X, FileText, ChevronDown, Route, Edit2, GraduationCap, Home, UserRound } from 'lucide-react';
import type { AppState } from '../hooks/useAppState';
import type { DirectionsState, MapStyleId } from '../types';
import type { AppFeatureFlags } from '../services/appFeatureService';
import { T_PALETTES, KML_TO_TERRITORY } from '../utils/mapConstants';
import { searchPlaces } from '../services/locationService';
import logo from '../assets/logo.png';

interface AppleMapsHUDProps {
  state: AppState;
  features: AppFeatureFlags;
  accountEmail: string;
  onManageAccount: () => void;
  onUpdate: (patch: Partial<AppState>) => void;
  onUpdateDirections: (patch: Partial<DirectionsState>) => void;
}

const MAP_STYLES: { id: MapStyleId; label: string }[] = [
  { id: 'satellite_google', label: 'Satélite' },
  { id: 'satellite_google_hybrid', label: 'Híbrido' },
  { id: 'google_roadmap', label: 'Mapa' },
  { id: 'carto', label: 'Carto Light' },
];

export default function AppleMapsHUD({ state, onUpdate, onUpdateDirections, features, accountEmail, onManageAccount }: AppleMapsHUDProps) {
  const [searchVal, setSearchVal] = useState('');
  const [suggestions, setSuggestions] = useState<{ display_name: string; lat: string; lon: string }[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [isSheetExpanded, setIsSheetExpanded] = useState(false);
  const [areaUnit, setAreaUnit] = useState<'km2' | 'ha'>('km2');
  const [expandedTerritoryId, setExpandedTerritoryId] = useState<number | null>(null);
  const [isMobileLayout, setIsMobileLayout] = useState(() => typeof window !== 'undefined' ? window.innerWidth < 1024 : false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchValueRef = useRef('');
  const sheetRef = useRef<HTMLDivElement>(null);

  // â”€â”€ Swipe gesture refs â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const touchStartY = useRef<number | null>(null);
  const touchStartTime = useRef<number>(0);
  const isDragging = useRef(false);
  const dragOffsetY = useRef(0);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', state.isDark ? 'dark' : 'light');
  }, [state.isDark]);

  // Expose global handler so MapContainer popup buttons can open the directions panel
  useEffect(() => {
    if (!features.directions) {
      delete (window as any)._openDirectionsFromSalida;
      return;
    }
    (window as any)._openDirectionsFromSalida = (name: string, coords: [number, number], role: 'origin' | 'dest') => {
      if (role === 'origin') {
        onUpdateDirections({ isOpen: true, originText: name, originCoords: coords });
      } else {
        onUpdateDirections({ isOpen: true, destText: name, destCoords: coords });
        navigator.geolocation?.getCurrentPosition(pos =>
          onUpdateDirections({ originText: 'Mi ubicación', originCoords: [pos.coords.longitude, pos.coords.latitude] })
        );
      }
    };
    return () => { delete (window as any)._openDirectionsFromSalida; };
  }, [features.directions, onUpdateDirections]);

  useEffect(() => {
    const updateLayout = () => setIsMobileLayout(window.innerWidth < 1024);
    updateLayout();
    window.addEventListener('resize', updateLayout);
    return () => window.removeEventListener('resize', updateLayout);
  }, []);

  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, []);

  function handleSearchInput(val: string) {
    searchValueRef.current = val;
    setSearchVal(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (!val.trim()) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    debounceRef.current = setTimeout(() => fetchSuggestions(val), 180);
  }

  async function triggerSearch(query: string) {
    const trimmed = query.trim();
    if (!trimmed) return;

    if (typeof window._triggerSearch === 'function') {
      return window._triggerSearch(trimmed);
    }

    try {
      const data = await searchPlaces(trimmed, 1);
      if (Array.isArray(data) && data[0] && window._mapInstance && typeof window._mapInstance.flyTo === 'function') {
        window._mapInstance.flyTo({ center: [parseFloat(data[0].lon), parseFloat(data[0].lat)], zoom: 16, duration: 650, easing: (t: number) => t, essential: true });
      }
    } catch {
      // Fallback silently if the external search fails.
    }
  }

  function submitSearch(valueOverride?: string) {
    const query = (valueOverride ?? searchValueRef.current).trim();
    if (!query) return;

    setShowSuggestions(false);
    triggerSearch(query);
  }

  async function fetchSuggestions(query: string) {
    try {
      const data = await searchPlaces(query, 5);
      setSuggestions(data);
      setShowSuggestions(data.length > 0);
    } catch { }
  }

  function selectSuggestion(r: { display_name: string; lat: string; lon: string }) {
    const parts = r.display_name.split(',');
    const shortName = parts.slice(0, 2).join(',').trim();
    setSearchVal(shortName);
    setShowSuggestions(false);

    const lat = parseFloat(r.lat);
    const lng = parseFloat(r.lon);

    if (typeof window._setSearchMarker === 'function') {
      window._setSearchMarker(lat, lng, shortName);
    } else if (window._mapInstance && typeof window._mapInstance.flyTo === 'function') {
      window._mapInstance.flyTo({ center: [lng, lat], zoom: 16, duration: 650, easing: (t: number) => t, essential: true });
    }

    onUpdate({
      selectedTerritory: {
        name: shortName,
        areaKm: '-',
        areaHa: 'Punto de Interés',
        lat,
        lng,
        color: '#52525B',
      }
    });

    setIsSheetExpanded(false);
  }

  function clearSearch() {
    searchValueRef.current = '';
    setSearchVal('');
    setSuggestions([]);
    setShowSuggestions(false);
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    window._setSearchMarker?.(null, null, '');
  }

  function changeStyle(id: MapStyleId, label: string) {
    window._setMapStyle?.(id, label);
    onUpdate({ styleMenuOpen: false });
  }

  function openDirectionsTo(name: string, lat: number, lng: number) {
    onUpdateDirections({ isOpen: true, destText: name, destCoords: [lng, lat], originText: 'Mi Ubicación' });
    navigator.geolocation?.getCurrentPosition(pos =>
      onUpdateDirections({ originCoords: [pos.coords.longitude, pos.coords.latitude] })
    );
  }

  // â”€â”€ Touch / swipe handlers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const onTouchStart = useCallback((e: React.TouchEvent) => {
    touchStartY.current = e.touches[0].clientY;
    touchStartTime.current = Date.now();
    isDragging.current = false;
    dragOffsetY.current = 0;
  }, []);

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    if (touchStartY.current === null) return;
    const dy = e.touches[0].clientY - touchStartY.current;
    if (Math.abs(dy) > 8) {
      isDragging.current = true;
      dragOffsetY.current = dy;
      if (sheetRef.current) {
        if ((isSheetExpanded && dy > 0) || (!isSheetExpanded && dy < 0)) {
          sheetRef.current.style.transform = `translateY(${dy}px)`;
          sheetRef.current.style.transition = 'none';
        }
      }
    }
  }, [isSheetExpanded]);

  const onTouchEnd = useCallback(() => {
    if (!isDragging.current) { touchStartY.current = null; return; }
    const elapsed = Date.now() - touchStartTime.current;
    const vel = Math.abs(dragOffsetY.current) / Math.max(elapsed, 1);

    if (sheetRef.current) {
      sheetRef.current.style.transform = '';
      sheetRef.current.style.transition = 'transform 0.22s cubic-bezier(0.16, 1, 0.3, 1)';
    }

    if (dragOffsetY.current < -40 || (dragOffsetY.current < 0 && vel > 0.4)) setIsSheetExpanded(true);
    else if (dragOffsetY.current > 40 || (dragOffsetY.current > 0 && vel > 0.4)) setIsSheetExpanded(false);
    touchStartY.current = null; isDragging.current = false; dragOffsetY.current = 0;
  }, []);

  const byTerritory = T_PALETTES.map(p => ({ palette: p, features: [] as typeof state.kmlFeatures[0][] }));
  state.kmlFeatures.forEach((f, i) => { const tid = KML_TO_TERRITORY[i] ?? 0; byTerritory[tid]?.features.push(f); });

  // ── Shared panel content ──────────────────────────────────────
  const SALIDAS = [
    { name: 'Hermana Rosita', emoji: '🏠', color: '#f472b6', desc: 'Vía Teleférico · Los Curos', coords: [-73.04020817769832, 6.927728386098536] as [number, number] },
    { name: 'Salón del Reino',  emoji: '🏗️', color: '#60a5fa', desc: 'Mesa de los Santos',           coords: [-73.03160662220827, 6.905360391287388] as [number, number] },
    { name: 'Parador de Acuarela', emoji: '🎨', color: '#34d399', desc: 'Los Santos · Santander',      coords: [-73.06223894977727, 6.856885309250927] as [number, number] },
  ];



  const PanelContent = () => (
    <div style={{ paddingTop: 14, paddingBottom: 32 }}>

      {/* ── Salidas para predicar ── */}
      {features.directions && <div style={{ marginBottom: 16 }}>
        <div style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', marginBottom: 8 }}>Salidas para predicar</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {SALIDAS.map((pt) => (
            <div key={pt.name} style={{ borderRadius: 16, border: `1px solid ${pt.color}44`, background: `linear-gradient(135deg, ${pt.color}18 0%, transparent 100%)`, padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 38, height: 38, borderRadius: 12, background: `linear-gradient(135deg, ${pt.color}, ${pt.color}88)`, display: 'grid', placeItems: 'center', fontSize: 20, flexShrink: 0 }}>{pt.emoji}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{pt.name}</div>
                <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 1 }}>{pt.desc}</div>
              </div>
              <button
                onClick={() => onUpdateDirections({ isOpen: true, originText: pt.name, originCoords: pt.coords })}
                style={{ flexShrink: 0, padding: '6px 11px', borderRadius: 10, border: 'none', background: pt.color, color: '#fff', fontSize: 11, fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5 }}>
                <Home size={12} /> Salir
              </button>
            </div>
          ))}
        </div>
      </div>}

      {/* Quick Actions */}
      {(() => {
        const quickActions = [
          ...(features.directions ? [{ icon: <Navigation size={18} />, label: 'Cómo llegar', active: false, white: true, action: () => { onUpdateDirections({ isOpen: true, originText: 'Mi Ubicación' }); setIsSheetExpanded(false); } }] : []),
          ...(features.s13 ? [
          { icon: <Edit2 size={18} />, label: 'Editar', active: state.isS13EditMode, white: false, action: () => {
            if (!state.isS13EditMode) {
              if (window.prompt("Ingrese la contraseña para activar el modo de edición:") === "CafeCaliente#45") {
                onUpdate({ isS13EditMode: true, isEstudiantesMode: false });
              } else {
                alert("Contraseña incorrecta.");
              }
            } else {
              onUpdate({ isS13EditMode: false });
            }
          } },
          { icon: <FileText size={18} />, label: 'S-13', active: state.s13PanelOpen, white: false, action: () => onUpdate({ s13PanelOpen: !state.s13PanelOpen }) },
          ] : []),
          ...(features.students ? [{ icon: <GraduationCap size={18} />, label: 'Estudiantes', active: state.isEstudiantesMode, white: false, action: () => onUpdate({ isEstudiantesMode: !state.isEstudiantesMode, isS13EditMode: false }) }] : []),
          ...(features.layers ? [{ icon: <Route size={18} />, label: 'Vías', active: state.roadsVisible, white: false, action: () => window._toggleRoads?.() }] : []),
        ];
        if (!quickActions.length) return null;
        return <div style={{ display: 'grid', gridTemplateColumns: `repeat(${quickActions.length}, 1fr)`, gap: 6, marginBottom: 14 }}>
        {quickActions.map((btn, i) => (
          <button key={i} onClick={btn.action} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
            <div className={btn.white ? 'glow-mono' : 'glow-subtle'} style={{ width: 44, height: 44, borderRadius: '50%', background: btn.white ? 'var(--text-primary)' : (btn.active ? 'var(--text-primary)' : 'var(--surface)'), color: (btn.white || btn.active) ? 'var(--glass-bg)' : 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: btn.white ? 'none' : '1px solid var(--border)' }}>
              {btn.icon}
            </div>
            <span style={{ fontSize: 9, fontWeight: 800, color: 'var(--text-primary)' }}>{btn.label}</span>
          </button>
        ))}
      </div>;
      })()}

      {/* Stats */}
      {features.territories && <div style={{ paddingTop: 14, borderTop: '1px solid var(--border)' }}>
        <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 8 }}>Estadísticas Territoriales</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 14 }}>
          {[
            { v: state.kmlFeatures.length || 7, l: 'Sectores', action: () => window._resetMapView?.() },
            { 
              v: areaUnit === 'km2' ? (state.totalAreaKm2 > 0 ? state.totalAreaKm2.toFixed(1) : '162.1') : ((state.totalAreaKm2 > 0 ? state.totalAreaKm2 : 162.1) * 100).toFixed(0), 
              l: areaUnit === 'km2' ? 'km²' : 'ha', 
              action: () => setAreaUnit(areaUnit === 'km2' ? 'ha' : 'km2') 
            },
            { v: state.subCount || 503, l: 'Sub-terr.', action: () => window._resetMapView?.() },
            { v: state.s13CompletedSubIds.size, l: 'Listos', action: () => onUpdate({ s13PanelOpen: !state.s13PanelOpen }) },
          ].map((s, i) => (
            <button key={i} onClick={s.action} 
              className="stat-btn"
              style={{ background: 'var(--surface)', padding: 10, borderRadius: 14, textAlign: 'center', border: '1px solid var(--border)', cursor: 'pointer', transition: 'all 0.2s', outline: 'none' }}>
              <div style={{ fontSize: 15, fontWeight: 900, color: 'var(--text-primary)' }}>{s.v}</div>
              <div style={{ fontSize: 8, fontWeight: 700, color: 'var(--text-muted)' }}>{s.l}</div>
            </button>
          ))}
        </div>

        <div style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', marginBottom: 8 }}>3 Grandes Territorios</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {T_PALETTES.map((p, i) => {
            const memberIndices = i === 0 ? [0, 2, 5] : i === 1 ? [1, 4] : [3, 6];
            const totalKm2 = memberIndices.map(idx => state.kmlFeatures[idx]?._area || 0).reduce((a, b) => a + b, 0);
            const isExp = expandedTerritoryId === i;
            return (
              <div key={i} style={{ display: 'flex', flexDirection: 'column', background: isExp ? p.color_base : 'var(--surface)', borderRadius: 16, overflow: 'hidden', border: `1px solid ${p.outline}66`, transition: 'all 0.3s ease' }}>
                <div onClick={() => setExpandedTerritoryId(isExp ? null : i)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', cursor: 'pointer' }}>
                  <div style={{ width: 14, height: 14, borderRadius: 3, background: p.color_base, border: `2px solid ${p.outline}`, flexShrink: 0 }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 12, fontWeight: 900, color: isExp ? '#FFFFFF' : 'var(--text-primary)' }}>{p.nombre}</div>
                    <div style={{ fontSize: 10, color: isExp ? 'var(--mono-900)' : 'var(--text-muted)' }}>{memberIndices.length} sectores • {totalKm2 > 0 ? totalKm2.toFixed(1) : '—'} km²</div>
                  </div>
                  <ChevronDown size={16} style={{ color: isExp ? '#FFFFFF' : 'var(--text-muted)', transform: isExp ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.3s' }} />
                </div>
                {isExp && (
                  <div style={{ padding: '0 8px 8px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {memberIndices.map(idx => {
                      const feat = state.kmlFeatures[idx];
                      if (!feat) return null;
                      const name = feat.properties?.name || feat.properties?.Name || `Sector ${idx + 1}`;
                      const area = feat._area ? feat._area.toFixed(2) : '?';
                      return (
                        <div key={idx}
                          onClick={() => { window._flyToFeature?.(feat, idx); onUpdate({ layerMode: 'subterritorios' }); setIsSheetExpanded(false); }}
                          style={{ padding: '8px 12px', background: 'var(--border)', borderRadius: 10, cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                          onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.background = 'var(--text-muted)'; }}
                          onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.background = 'var(--border)'; }}>
                          <div style={{ fontSize: 11, fontWeight: 800, color: '#FFFFFF' }}>{name}</div>
                          <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.7)', fontWeight: 600 }}>{area} km²</div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>}
    </div>
  );

  // â”€â”€ Search bar shared â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  function renderSearchBar(onFocusExpand?: () => void) {
    return (
      <div style={{ position: 'relative' }}>
        <div
          onClick={(e) => {
            const target = e.target as HTMLElement;
            if (target.closest('input') || target.closest('button')) {
              e.stopPropagation();
              return;
            }
            onFocusExpand?.();
          }}
          style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'var(--surface)', padding: '12px 14px', borderRadius: 18, border: '1px solid var(--border)', cursor: onFocusExpand ? 'pointer' : 'text' }}
        >
          <Search size={16} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <input
            type="text"
            value={searchVal}
            onChange={e => handleSearchInput(e.target.value)}
            onInput={e => handleSearchInput((e.target as HTMLInputElement).value)}
            onFocus={() => { onFocusExpand?.(); const current = searchValueRef.current; if (current.trim()) fetchSuggestions(current); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submitSearch(e.currentTarget.value);
              }
            }}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            placeholder="Buscar en Mesa de los Santos..."
            style={{ flex: 1, background: 'none', border: 'none', outline: 'none', fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', fontFamily: 'inherit' }}
          />
          {searchVal && (
            <button type="button" onClick={(e) => { e.stopPropagation(); clearSearch(); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' }}>
              <X size={14} />
            </button>
          )}
          <button type="button" onClick={(e) => { e.stopPropagation(); submitSearch(); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', padding: 0 }}>
            <Search size={14} />
          </button>
        </div>
        {showSuggestions && suggestions.length > 0 && (
          <div className="apple-glass" style={{ position: 'absolute', top: 'calc(100% + 8px)', left: 0, right: 0, borderRadius: 20, overflow: 'hidden', zIndex: 200 }}>
            {suggestions.map((r, i) => (
              <div key={i} onClick={() => selectSuggestion(r)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', cursor: 'pointer', borderBottom: '1px solid var(--border)' }}>
                <MapPin size={14} style={{ color: 'var(--text-primary)', flexShrink: 0 }} />
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>{r.display_name.split(',').slice(0, 2).join(',')}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      {/* Backdrop — collapse sheet on tap outside (mobile only) */}
      {isSheetExpanded && !state.directions.isOpen && (
        <div onClick={() => setIsSheetExpanded(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 118, pointerEvents: 'all' }}
          className="mobile-only" />
      )}
      {state.menuOpen && (
        <div onClick={() => onUpdate({ menuOpen: false })}
          style={{ position: 'fixed', inset: 0, zIndex: 98, pointerEvents: 'all' }} />
      )}

      {/* ── DESKTOP: Fixed Left Sidebar ─────────────────────────── */}
      <div className="desktop-sidebar apple-glass" style={{
        position: 'fixed',
        top: 0,
        left: 0,
        bottom: 0,
        width: 320,
        zIndex: 120,
        pointerEvents: 'all',
        display: 'flex',
        flexDirection: 'column',
        borderRadius: '0 24px 24px 0',
        overflow: 'hidden',
      }}>
        {/* Sidebar Header */}
        <div style={{ padding: '16px 20px 14px', borderBottom: '1px solid var(--border)', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 12 }}>
          <img src={logo} alt="Logo Mesa de los Santos" style={{ width: 40, height: 40, objectFit: 'contain', flexShrink: 0, filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.18))' }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 900, marginBottom: 2, letterSpacing: '-0.3px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Mesa de los Santos</div>
            <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 600 }}>Piedecuesta, Santander</div>
          </div>
          <button type="button" className="apple-glass glow-mono" title={`Sesión: ${accountEmail} · Cambiar cuenta`} aria-label={`Sesión ${accountEmail}. Cambiar cuenta`} onClick={onManageAccount} style={{ width: 38, height: 38, flex: '0 0 38px', display: 'grid', placeItems: 'center', border: '1px solid var(--border)', borderRadius: 13, color: 'var(--text-primary)', cursor: 'pointer' }}><UserRound size={17}/></button>
        </div>
        {/* Search bar below header */}
        <div style={{ padding: '12px 20px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
          {!isMobileLayout && features.search && renderSearchBar()}
        </div>

        {/* Sidebar Controls Row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 20px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
          {/* Map style selector */}
          {features.layers && <div style={{ position: 'relative', flex: 1 }}>
            <button className="apple-glass glow-mono"
              onClick={(e) => { e.stopPropagation(); onUpdate({ styleMenuOpen: !state.styleMenuOpen }); }}
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderRadius: 16, border: 'none', cursor: 'pointer', color: 'var(--text-primary)', fontSize: 12, fontWeight: 800, width: '100%' }}>
              <Globe size={14} /><span style={{ flex: 1, textAlign: 'left' }}>{state.activeStyleLabel}</span><ChevronDown size={11} />
            </button>
            {state.styleMenuOpen && (
              <div className="apple-glass" onClick={e => e.stopPropagation()}
                style={{ position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0, borderRadius: 16, overflow: 'hidden', zIndex: 200 }}>
                {MAP_STYLES.map(s => (
                  <button key={s.id} onClick={() => changeStyle(s.id, s.label)}
                    style={{ display: 'block', width: '100%', textAlign: 'left', padding: '9px 14px', border: 'none', background: state.activeMapStyle === s.id ? 'var(--surface)' : 'transparent', color: 'var(--text-primary)', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                    {s.label}
                  </button>
                ))}
              </div>
            )}
          </div>}
          <button className="apple-glass glow-mono" onClick={() => onUpdate({ isDark: !state.isDark })}
            style={{ width: 38, height: 38, borderRadius: '50%', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-primary)', flexShrink: 0 }}>
            {state.isDark ? <Moon size={16} /> : <Sun size={16} />}
          </button>
          <button className="apple-glass glow-mono" onClick={() => window._geolocateMe?.()}
            style={{ width: 38, height: 38, borderRadius: '50%', border: '1px solid var(--border)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: state.isRealtimeLocationActive ? 'var(--glass-bg)' : 'var(--text-primary)', background: state.isRealtimeLocationActive ? 'var(--text-primary)' : 'var(--surface)', flexShrink: 0, boxShadow: 'none' }}>
            <Compass size={17} />
          </button>
        </div>

        {/* Sidebar Scrollable Content */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '0 20px', overscrollBehavior: 'contain' }}>
          <PanelContent />
        </div>
      </div>

      {/* ── Territory Info Card (unified, always visible) ───────────── */}
      {state.selectedTerritory && (
        <div style={{
          position: 'fixed',
          bottom: isMobileLayout
            ? 'calc(100px + env(safe-area-inset-bottom))'
            : 30,
          left: isMobileLayout ? '50%' : 340,
          transform: isMobileLayout ? 'translateX(-50%)' : 'none',
          zIndex: 180,
          pointerEvents: 'all',
          width: 320,
          maxWidth: isMobileLayout ? 'calc(100vw - 32px)' : 'calc(100vw - 360px)',
        }}>
          <div className="apple-glass glow-mono" style={{ borderRadius: 22, padding: '14px 16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ width: 10, height: 10, borderRadius: '50%', background: state.selectedTerritory.color, border: '1px solid var(--border)', flexShrink: 0 }} />
                <div>
                  <div style={{ fontSize: 16, fontWeight: 900, letterSpacing: '-0.4px' }}>{state.selectedTerritory.name}</div>
                  <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 600 }}>{state.selectedTerritory.areaHa} ha &bull; Mesa de los Santos</div>
                </div>
              </div>
              <button onClick={() => onUpdate({ selectedTerritory: null })} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 4, flexShrink: 0 }}>
                <X size={16} />
              </button>
            </div>
            <button onClick={() => { openDirectionsTo(state.selectedTerritory!.name, state.selectedTerritory!.lat, state.selectedTerritory!.lng); onUpdate({ selectedTerritory: null }); }}
              style={{ width: '100%', background: 'var(--text-primary)', color: 'var(--glass-bg)', border: 'none', padding: '11px', borderRadius: 14, fontSize: 13, fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <Navigation size={14} /> <span>Cómo llegar</span>
            </button>
          </div>
        </div>
      )}

      {/* ── MOBILE: Floating Right Controls ─────────────────────── */}
      <div className="mobile-only" style={{ position: 'fixed', top: 'calc(20px + env(safe-area-inset-top))', right: 20, display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-end', pointerEvents: 'all', zIndex: 110 }}>
        {features.layers && <div style={{ position: 'relative' }}>
          <button className="apple-glass glow-mono"
            onClick={(e) => { e.stopPropagation(); onUpdate({ styleMenuOpen: !state.styleMenuOpen }); }}
            style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '10px 14px', borderRadius: 20, border: 'none', cursor: 'pointer', color: 'var(--text-primary)', fontSize: 13, fontWeight: 800 }}>
            <Globe size={16} /><span>{state.activeStyleLabel}</span><ChevronDown size={12} />
          </button>
          {state.styleMenuOpen && (
            <div className="apple-glass" onClick={e => e.stopPropagation()}
              style={{ position: 'absolute', top: 'calc(100% + 8px)', right: 0, minWidth: 150, borderRadius: 20, overflow: 'hidden', zIndex: 200 }}>
              {MAP_STYLES.map(s => (
                <button key={s.id} onClick={() => changeStyle(s.id, s.label)}
                  style={{ display: 'block', width: '100%', textAlign: 'left', padding: '10px 16px', border: 'none', background: state.activeMapStyle === s.id ? 'var(--surface)' : 'transparent', color: 'var(--text-primary)', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                  {s.label}
                </button>
              ))}
            </div>
          )}
        </div>}
        <button className="apple-glass glow-mono" onClick={() => onUpdate({ isDark: !state.isDark })}
          style={{ width: 44, height: 44, borderRadius: '50%', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-primary)' }}>
          {state.isDark ? <Moon size={18} /> : <Sun size={18} />}
        </button>
        <button className="apple-glass glow-mono" onClick={() => window._geolocateMe?.()}
          style={{ width: 44, height: 44, borderRadius: '50%', border: '1px solid var(--border)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: state.isRealtimeLocationActive ? 'var(--glass-bg)' : 'var(--text-primary)', background: state.isRealtimeLocationActive ? 'var(--text-primary)' : 'var(--surface)', boxShadow: 'none' }}>
          <Compass size={20} />
        </button>
        <button className="apple-glass glow-mono" onClick={onManageAccount} title={`Cambiar cuenta (${accountEmail})`} aria-label={`Cambiar cuenta, sesión actual ${accountEmail}`} style={{ width: 44, height: 44, borderRadius: '50%', border: '1px solid var(--border)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-primary)' }}><UserRound size={18}/></button>
      </div>

      {/* ── MOBILE: Bottom Sheet ──────────────────────────────── */}
      {!state.directions.isOpen && (
        <div className="mobile-only" style={{ position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 119, pointerEvents: 'none' }}>
          <div ref={sheetRef} className="apple-glass" style={{ borderRadius: '24px 24px 0 0', pointerEvents: 'all', padding: '14px 20px calc(8px + env(safe-area-inset-bottom))', transition: 'transform 0.22s cubic-bezier(0.16, 1, 0.3, 1)' }}>

            {/* Draggable Header Area */}
            <div
              onTouchStart={onTouchStart}
              onTouchMove={onTouchMove}
              onTouchEnd={onTouchEnd}
            >
              {/* Handle pill */}
              <div
                onClick={() => setIsSheetExpanded(prev => !prev)}
                style={{ width: 38, height: 4, background: 'var(--text-muted)', borderRadius: 2, margin: '0 auto 14px', opacity: 0.45, cursor: 'pointer' }}
              />

              {/* Search Bar */}
                {isMobileLayout && features.search && (
                <div onClick={() => { if (!isSheetExpanded) setIsSheetExpanded(true); }}>
                  {renderSearchBar(() => setIsSheetExpanded(true))}
                </div>
              )}
            </div>

            {/* Expanded content */}
            <div style={{
              maxHeight: isSheetExpanded ? '70vh' : 0,
              opacity: isSheetExpanded ? 1 : 0,
              overflow: isSheetExpanded ? 'auto' : 'hidden',
              transition: 'max-height 0.22s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.22s cubic-bezier(0.16, 1, 0.3, 1)',
            }}>
              <PanelContent />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
