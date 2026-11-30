import { useState, useEffect, useRef } from 'react';
import { Menu, FileText, Sun, Moon, Globe, MapPin, X, Search, ChevronDown } from 'lucide-react';
import type { AppState } from '../hooks/useAppState';
import { T_PALETTES, KML_TO_TERRITORY } from '../utils/mapConstants';
import type { MapStyleId } from '../types';

interface HUDProps {
  state: AppState;
  onUpdate: (patch: Partial<AppState>) => void;
}

const MAP_STYLES: { id: MapStyleId; label: string }[] = [
  { id: 'satellite_google', label: 'G-Sat' },
  { id: 'satellite_google_hybrid', label: 'G-Híbrido' },
  { id: 'google_roadmap', label: 'G-Mapa' },
  { id: 'carto', label: 'Carto' },
];

export default function HUD({ state, onUpdate }: HUDProps) {
  const [searchVal, setSearchVal] = useState('');
  const [suggestions, setSuggestions] = useState<{ display_name: string; lat: string; lon: string }[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Theme ────────────────────────────────────────────────
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', state.isDark ? 'dark' : 'light');
  }, [state.isDark]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, []);

  // ── Search autocomplete ──────────────────────────────────
  function handleSearchInput(val: string) {
    setSearchVal(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (!val.trim()) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    debounceRef.current = setTimeout(() => fetchSuggestions(val), 250);
  }

  async function fetchSuggestions(query: string) {
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=5&countrycodes=co&addressdetails=1`, { headers: { 'Accept-Language': 'es' } });
      const data = await res.json();
      setSuggestions(data);
      setShowSuggestions(data.length > 0);
    } catch { }
  }

  function selectSuggestion(r: { display_name: string; lat: string; lon: string }) {
    const parts = r.display_name.split(',');
    setSearchVal(parts.slice(0, 2).join(',').trim());
    setShowSuggestions(false);
    window._mapInstance?.flyTo({ center: [parseFloat(r.lon), parseFloat(r.lat)], zoom: 16, duration: 1200 });
  }

  function clearSearch() {
    setSearchVal('');
    setSuggestions([]);
    setShowSuggestions(false);
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
  }

  // ── Map style change ─────────────────────────────────────
  function changeStyle(id: MapStyleId, label: string) {
    window._setMapStyle?.(id, label);
    onUpdate({ styleMenuOpen: false });
  }

  // ── Group KML features by territory ─────────────────────
  const byTerritory: { palette: typeof T_PALETTES[0]; features: typeof state.kmlFeatures[0][] }[] = T_PALETTES.map(p => ({ palette: p, features: [] }));
  state.kmlFeatures.forEach((f, i) => {
    const tid = KML_TO_TERRITORY[i] ?? 0;
    byTerritory[tid]?.features.push(f);
  });

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 100, pointerEvents: 'none' }}>

      {/* ── Tap overlay (close menu) ── */}
      {state.menuOpen && (
        <div
          onClick={() => onUpdate({ menuOpen: false })}
          style={{ position: 'fixed', inset: 0, zIndex: 98, pointerEvents: 'all' }}
        />
      )}

      {/* ── Top Bar ── */}
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, padding: '16px 16px 12px', display: 'flex', alignItems: 'flex-start', gap: 10, pointerEvents: 'none' }}>

        {/* Logo */}
        <div className="liquid-glass" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', borderRadius: 24, flexShrink: 0, pointerEvents: 'all' }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" width={18} height={18}>
            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" />
          </svg>
          <div>
            <div style={{ fontSize: 11, fontWeight: 900, lineHeight: 1.2 }}>Territorios</div>
            <div style={{ fontSize: 10, color: 'var(--text-secondary)', lineHeight: 1.2 }}>Mesa de los Santos</div>
          </div>
          {state.kmlFeatures.length > 0 && (
            <span style={{ fontSize: 9, fontWeight: 800, background: 'var(--text-primary)', color: 'var(--glass-bg)', borderRadius: 8, padding: '2px 6px', marginLeft: 4 }}>
              {state.kmlFeatures.length} polígonos
            </span>
          )}
        </div>

        {/* Search Bar */}
        <div style={{ flex: 1, position: 'relative', pointerEvents: 'all' }}>
          <div className="liquid-glass" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 24 }}>
            <Search size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            <input
              type="text"
              value={searchVal}
              onChange={e => handleSearchInput(e.target.value)}
              onFocus={() => searchVal.length >= 2 && fetchSuggestions(searchVal)}
              placeholder="Buscar lugar..."
              style={{ flex: 1, background: 'none', border: 'none', outline: 'none', fontSize: 13, color: 'var(--text-primary)', fontFamily: 'inherit' }}
            />
            {searchVal && (
              <button onClick={clearSearch} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', padding: 2 }}>
                <X size={14} />
              </button>
            )}
            <button
              onClick={() => window._triggerSearch?.(searchVal)}
              style={{ background: 'var(--text-primary)', color: 'var(--glass-bg)', border: 'none', borderRadius: 16, padding: '4px 10px', fontSize: 11, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
            >
              Buscar
            </button>
          </div>

          {/* Suggestions dropdown */}
          {showSuggestions && suggestions.length > 0 && (
            <div className="liquid-glass" style={{ position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0, borderRadius: 16, overflow: 'hidden', zIndex: 200 }}>
              {suggestions.map((r, i) => {
                const parts = r.display_name.split(',');
                return (
                  <div
                    key={i}
                    onClick={() => selectSuggestion(r)}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', cursor: 'pointer', borderBottom: i < suggestions.length - 1 ? '1px solid var(--border)' : 'none' }}
                    onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.background = 'var(--border)'; }}
                    onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.background = 'transparent'; }}
                  >
                    <MapPin size={13} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>{parts.slice(0, 2).join(',').trim()}</div>
                      <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{parts.slice(2, 4).join(',').trim()}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Controls Group */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end', pointerEvents: 'all' }}>
          {/* Territories Menu */}
          <button
            className="liquid-glass"
            onClick={() => onUpdate({ menuOpen: !state.menuOpen })}
            style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 20, border: 'none', cursor: 'pointer', color: 'var(--text-primary)', fontSize: 11, fontWeight: 700 }}
          >
            <Menu size={14} />
            <span>Territorios</span>
            {state.kmlFeatures.length > 0 && (
              <span style={{ fontSize: 9, background: 'var(--accent)', color: 'white', borderRadius: 8, padding: '1px 5px' }}>
                {state.kmlFeatures.length}
              </span>
            )}
          </button>

          {/* S-13 Button */}
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className="liquid-glass"
              onClick={() => {
                if (!state.isS13EditMode) {
                  if (window.prompt("Ingrese la contraseña para activar el modo de edición:") === "CafeCaliente#45") {
                    onUpdate({ isS13EditMode: true });
                  } else {
                    alert("Contraseña incorrecta.");
                  }
                } else {
                  onUpdate({ isS13EditMode: false });
                }
              }}
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 20, border: '1px solid var(--border)', cursor: 'pointer', fontSize: 11, fontWeight: 700, color: 'var(--text-primary)', background: state.isS13EditMode ? 'var(--surface)' : 'var(--glass-bg)' }}
            >
              <FileText size={14} style={{ color: 'var(--text-primary)' }} />
              <span>Registro</span>
            </button>

            {/* Theme */}
            <button
              className="liquid-glass"
              onClick={() => onUpdate({ isDark: !state.isDark })}
              style={{ width: 34, height: 34, borderRadius: '50%', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent)' }}
            >
              {state.isDark ? <Moon size={15} /> : <Sun size={15} />}
            </button>

            {/* Map style selector */}
            <div style={{ position: 'relative' }}>
              <button
                className="liquid-glass"
                onClick={(e) => { e.stopPropagation(); onUpdate({ styleMenuOpen: !state.styleMenuOpen }); }}
                style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '7px 10px', borderRadius: 20, border: '1px solid var(--border)', cursor: 'pointer', color: 'var(--text-primary)', fontSize: 11, fontWeight: 700 }}
              >
                <Globe size={13} />
                <span>{state.activeStyleLabel}</span>
                <ChevronDown size={10} />
              </button>
              {state.styleMenuOpen && (
                <div className="liquid-glass" onClick={e => e.stopPropagation()} style={{ position: 'absolute', top: 'calc(100% + 6px)', right: 0, minWidth: 140, borderRadius: 16, overflow: 'hidden', zIndex: 200 }}>
                  {MAP_STYLES.map(s => (
                    <button
                      key={s.id}
                      onClick={() => changeStyle(s.id, s.label)}
                      style={{ display: 'block', width: '100%', textAlign: 'left', padding: '9px 14px', border: 'none', background: state.activeMapStyle === s.id ? 'var(--surface)' : 'transparent', color: 'var(--text-primary)', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── Territories Dropdown Menu ── */}
      {state.menuOpen && (
        <div
          className="liquid-glass"
          onClick={e => e.stopPropagation()}
          style={{ position: 'absolute', top: 90, left: 16, width: 280, borderRadius: 20, zIndex: 200, pointerEvents: 'all', maxHeight: '60vh', overflowY: 'auto' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px 10px', borderBottom: '1px solid var(--border)' }}>
            <span style={{ fontSize: 11, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--text-muted)' }}>Sectores</span>
            <button onClick={() => onUpdate({ menuOpen: false })} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' }}><X size={15} /></button>
          </div>
          <div style={{ padding: '8px 12px 12px' }}>
            {byTerritory.map((group, tid) => (
              group.features.length === 0 ? null : (
                <div key={tid} style={{ marginBottom: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 6px', borderRadius: 10, background: group.palette.color_base + '18', marginBottom: 4 }}>
                    <div style={{ width: 8, height: 8, borderRadius: '50%', background: group.palette.color_base, flexShrink: 0 }} />
                    <span style={{ fontSize: 9, fontWeight: 900, color: group.palette.color_base, textTransform: 'uppercase', letterSpacing: '0.08em' }}>{group.palette.nombre}</span>
                  </div>
                  {group.features.map((f, fi) => {
                    const name = f.properties?.name || f.properties?.Name || `Sector ${fi + 1}`;
                    const area = f._area ? `${f._area.toFixed(2)} km²` : '';
                    return (
                      <div
                        key={fi}
                        onClick={() => { window._flyToFeature?.(f, fi); onUpdate({ menuOpen: false }); }}
                        style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px 8px 18px', borderRadius: 12, cursor: 'pointer', marginBottom: 2, borderLeft: `2px solid ${group.palette.color_base}40` }}
                        onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.background = group.palette.color_base + '12'; }}
                        onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.background = 'transparent'; }}
                      >
                        <div style={{ width: 24, height: 24, borderRadius: 8, background: group.palette.color_base + '18', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          <svg viewBox="0 0 24 24" fill="none" stroke={group.palette.color_base} strokeWidth="2" width={12} height={12}><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21 3 6" /></svg>
                        </div>
                        <div>
                          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>{name}</div>
                          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{area}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ))}
            {state.kmlFeatures.length === 0 && (
              <p style={{ fontSize: 11, color: 'var(--text-muted)', textAlign: 'center', padding: 16 }}>Cargando polígonos...</p>
            )}
          </div>
        </div>
      )}

      {/* ── Bottom Drawer ── */}
      <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, pointerEvents: 'all' }}>
        <div className="liquid-glass" style={{ borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: '12px 20px 32px' }}>
          <div style={{ width: 40, height: 4, background: 'var(--text-muted)', borderRadius: 2, margin: '0 auto 14px', opacity: 0.4 }} />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 900 }}>Mesa de los Santos</div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Piedecuesta, Santander</div>
            </div>
            {state.isS13EditMode && (
              <span style={{ fontSize: 10, fontWeight: 800, background: 'var(--surface)', color: 'var(--text-primary)', borderRadius: 10, padding: '4px 10px', border: '1px solid var(--border)' }}>
                Modo Registro S-13
              </span>
            )}
          </div>

          {/* Stats */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 8, marginBottom: 14 }}>
            {[
              { val: state.kmlFeatures.length || '—', label: 'Polígonos', color: 'var(--text-primary)' },
              { val: state.totalAreaKm2 > 0 ? state.totalAreaKm2.toFixed(1) : '—', label: 'Área km²', color: 'var(--text-secondary)' },
              { val: state.subCount || '…', label: 'Sub-terr.', color: 'var(--text-muted)' },
              { val: `${state.s13CompletedSubIds.size}`, label: 'Completados', color: 'var(--text-primary)' },
            ].map((s, i) => (
              <div key={i} style={{ background: 'var(--surface)', borderRadius: 14, padding: '10px 6px', textAlign: 'center', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 16, fontWeight: 900, color: s.color }}>{s.val}</div>
                <div style={{ fontSize: 8, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginTop: 2 }}>{s.label}</div>
              </div>
            ))}
          </div>

          {/* Territory Legend */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {T_PALETTES.map((tp, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderRadius: 12, background: 'var(--surface)', border: '1px solid var(--border)' }}>
                <div style={{ width: 10, height: 10, borderRadius: '50%', background: tp.color_base, flexShrink: 0 }} />
                <span style={{ fontSize: 11, fontWeight: 800, color: tp.color_base }}>{tp.nombre}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── My Location FAB ── */}
      <button
        className="liquid-glass"
        onClick={() => window._geolocateMe?.()}
        title="Centrar en mi ubicación"
        style={{ position: 'absolute', bottom: 220, right: 14, width: 44, height: 44, borderRadius: '50%', border: '1px solid var(--border)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: state.isRealtimeLocationActive ? 'var(--glass-bg)' : 'var(--text-primary)', background: state.isRealtimeLocationActive ? 'var(--text-primary)' : 'var(--surface)', pointerEvents: 'all', zIndex: 101, boxShadow: 'none' }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" width={20} height={20}>
          <circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="3" />
          <line x1="12" y1="1" x2="12" y2="4" /><line x1="12" y1="20" x2="12" y2="23" />
          <line x1="1" y1="12" x2="4" y2="12" /><line x1="20" y1="12" x2="23" y2="12" />
        </svg>
      </button>

      {/* ── S-13 hint ── */}
      {state.isS13EditMode && (
        <div style={{ position: 'absolute', top: 100, left: '50%', transform: 'translateX(-50%)', background: '#18181B', color: 'white', padding: '8px 18px', borderRadius: 20, fontSize: 12, fontWeight: 700, pointerEvents: 'none', whiteSpace: 'nowrap', border: '1px solid #3F3F46' }}>
          📍 Clic en un sub-territorio para marcar como completado
        </div>
      )}
    </div>
  );
}
