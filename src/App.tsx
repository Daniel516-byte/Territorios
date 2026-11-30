import React, { Suspense, useEffect, useState, useCallback } from 'react';
import { useAppState } from './hooks/useAppState';
import { preloadAllAssets, forceRefreshAssets } from './utils/assetPreloader';
import AdminDashboard from './AdminDashboard';

const MapContainer = React.lazy(() => import('./components/MapContainer'));
const AppleMapsHUD = React.lazy(() => import('./components/AppleMapsHUD'));
const DirectionsPanel = React.lazy(() => import('./components/DirectionsPanel'));
const S13Panel = React.lazy(() => import('./components/S13Panel'));

function TerritoryApp() {
  const { state, update, updateDirections } = useAppState();
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshLabel, setRefreshLabel] = useState('Actualizar datos del mapa');

  useEffect(() => {
    void preloadAllAssets();
  }, []);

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

  return (
    <>
      {/* ── Connectivity & refresh bar (top-left) ─────────────────── */}
      {!isOnline && (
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

      {isOnline && (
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

      <Suspense fallback={null}>
        <MapContainer state={state} onUpdate={update} />
      </Suspense>
      <Suspense fallback={null}>
        <AppleMapsHUD state={state} onUpdate={update} onUpdateDirections={updateDirections} />
      </Suspense>
      {state.directions.isOpen ? (
        <Suspense fallback={null}>
          <DirectionsPanel state={state} onUpdateDirections={updateDirections} onUpdateState={update} />
        </Suspense>
      ) : null}

      {state.s13PanelOpen ? (
        <Suspense fallback={null}>
          <S13Panel state={state} onUpdate={update} />
        </Suspense>
      ) : null}
    </>
  );
}

function App() {
  const isAdminRoute = typeof window !== 'undefined' && window.location.pathname.replace(/\/$/, '') === '/admin';
  return isAdminRoute ? <AdminDashboard /> : <TerritoryApp />;
}

export default App;
