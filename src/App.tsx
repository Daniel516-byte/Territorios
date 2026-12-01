import React, { Suspense, useEffect, useState, useCallback } from 'react';
import { useAppState } from './hooks/useAppState';
import { preloadAllAssets, forceRefreshAssets } from './utils/assetPreloader';
import { DEFAULT_APP_FEATURES, subscribeLaMesaFeatures } from './services/appFeatureService';
import AdminDashboard from './AdminDashboard';

const MapContainer = React.lazy(() => import('./components/MapContainer'));
const AppleMapsHUD = React.lazy(() => import('./components/AppleMapsHUD'));
const DirectionsPanel = React.lazy(() => import('./components/DirectionsPanel'));
const S13Panel = React.lazy(() => import('./components/S13Panel'));

function TerritoryApp() {
  const { state, update, updateDirections } = useAppState();
  const [features, setFeatures] = useState(DEFAULT_APP_FEATURES);
  const [featureConfigLoaded, setFeatureConfigLoaded] = useState(false);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshLabel, setRefreshLabel] = useState('Actualizar datos del mapa');

  useEffect(() => {
    if (featureConfigLoaded && features.offline) void preloadAllAssets();
  }, [featureConfigLoaded, features.offline]);

  useEffect(() => subscribeLaMesaFeatures(
    next => { setFeatures(next); setFeatureConfigLoaded(true); },
    error => { console.warn('No se pudieron cargar las opciones web:', error); setFeatureConfigLoaded(true); },
  ), []);

  useEffect(() => {
    if (!features.s13) update({ s13PanelOpen: false, isS13EditMode: false });
    if (!features.students) update({ isEstudiantesMode: false });
    if (!features.layers) update({ styleMenuOpen: false });
    if (!features.directions && state.directions.isOpen) updateDirections({ isOpen: false });
  }, [features, state.directions.isOpen, update, updateDirections]);

  const handleForceRefresh = useCallback(async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    setRefreshLabel('Descargando...');
    try {
      await forceRefreshAssets((_, text) => setRefreshLabel(text));
      setRefreshLabel('¡Datos actualizados!');
      setTimeout(() => window.location.reload(), 800);
    } catch {
      setRefreshLabel('Error al actualizar');
      setTimeout(() => {
        setIsRefreshing(false);
        setRefreshLabel('Actualizar datos del mapa');
      }, 2500);
    }
  }, [isRefreshing]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (!featureConfigLoaded) return <div style={{ position: 'fixed', inset: 0, display: 'grid', placeItems: 'center', background: '#050505', color: '#fff', font: '600 14px -apple-system, BlinkMacSystemFont, sans-serif' }}>Cargando Mesa de los Santos…</div>;

  return (
    <>
      {/* ── Connectivity & refresh bar (top-left) ─────────────────── */}
      {features.offline && !isOnline && (
        <div style={{
          position: 'fixed', top: 12, left: 12,
          zIndex: 220, background: 'rgba(24,24,27,0.97)', color: '#FFF',
          border: '1px solid rgba(255,255,255,0.14)', borderRadius: 999,
          padding: '7px 16px', fontSize: 12, fontWeight: 700,
          boxShadow: '0 10px 30px rgba(0,0,0,0.35)', whiteSpace: 'nowrap',
          display: 'flex', alignItems: 'center', gap: 8,
        }}>
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#ef4444', flexShrink: 0, display: 'inline-block' }} />
          Sin conexión — usando datos guardados
        </div>
      )}

      {features.refresh && isOnline && (
        <button
          onClick={handleForceRefresh}
          disabled={isRefreshing}
          style={{
            position: 'fixed', top: 12, left: 12, zIndex: 220,
            background: isRefreshing ? 'rgba(24,24,27,0.97)' : 'rgba(24,24,27,0.85)',
            color: isRefreshing ? '#A1A1AA' : '#FFF',
            border: '1px solid rgba(255,255,255,0.12)', borderRadius: 999,
            padding: '7px 14px', fontSize: 11, fontWeight: 700,
            boxShadow: '0 4px 12px rgba(0,0,0,0.3)', cursor: isRefreshing ? 'default' : 'pointer',
            display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap',
            transition: 'opacity 0.2s',
          }}
        >
          <span style={{
            display: 'inline-block', width: 14, height: 14,
            border: '2px solid currentColor', borderTopColor: 'transparent',
            borderRadius: '50%',
            animation: isRefreshing ? 'spin 0.7s linear infinite' : 'none',
          }} />
          {refreshLabel}
        </button>
      )}
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>

      {features.map ? <>
      <Suspense fallback={null}>
        <MapContainer state={state} onUpdate={update} offlineEnabled={features.offline} />
      </Suspense>
      <Suspense fallback={null}>
        <AppleMapsHUD state={state} onUpdate={update} onUpdateDirections={updateDirections} features={features} />
      </Suspense>
      {features.directions && state.directions.isOpen ? (
        <Suspense fallback={null}>
          <DirectionsPanel state={state} onUpdateDirections={updateDirections} onUpdateState={update} />
        </Suspense>
      ) : null}

      {features.s13 && state.s13PanelOpen ? (
        <Suspense fallback={null}>
          <S13Panel state={state} onUpdate={update} reportsEnabled={features.reports} />
        </Suspense>
      ) : null}
      </> : <div className="web-feature-disabled"><span>Territorios · Mesa</span><h1>Mapa no disponible</h1><p>El mapa territorial está desactivado temporalmente por administración.</p></div>}
    </>
  );
}

function App() {
  const isAdminRoute = typeof window !== 'undefined' && window.location.pathname.replace(/\/$/, '') === '/admin';
  return isAdminRoute ? <AdminDashboard /> : <TerritoryApp />;
}

export default App;
