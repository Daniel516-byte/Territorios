import { useEffect, useState } from 'react';
import { browserLocalPersistence, onAuthStateChanged, setPersistence, signInWithPopup, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { ArrowRight, CircleAlert, Globe2, LoaderCircle, LogOut, ShieldCheck } from 'lucide-react';
import { ABSOLUTE_ADMIN_EMAIL } from '../services/adminService';
import { auth, googleProvider } from '../services/firebase';
import { loadPortalApps, type PortalApp } from '../services/portalService';
import '../access.css';

export default function AccessPortal() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [apps, setApps] = useState<PortalApp[]>([]);
  const [appsLoading, setAppsLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => onAuthStateChanged(auth, nextUser => {
    setUser(nextUser);
    setAuthReady(true);
    setError('');
  }), []);

  useEffect(() => {
    if (!user) { setApps([]); return; }
    let active = true;
    setAppsLoading(true);
    void loadPortalApps().then(nextApps => {
      if (active) setApps(nextApps);
    }).catch(loadError => {
      if (active) setError(`No se pudo consultar la app de La Mesa en Firestore. Revisa las reglas públicas de lectura para adminApps/la-mesa. ${loadError instanceof Error ? loadError.message : ''}`);
    }).finally(() => { if (active) setAppsLoading(false); });
    return () => { active = false; };
  }, [user]);

  async function startGoogleSession() {
    setBusy(true); setError('');
    try {
      await setPersistence(auth, browserLocalPersistence);
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, googleProvider);
    } catch (loginError) {
      setError(loginErrorMessage(loginError));
    } finally { setBusy(false); }
  }

  async function switchAccount() {
    setBusy(true); setError('');
    sessionStorage.removeItem('territorios:selectedApp');
    try { await signOut(auth); }
    catch (signOutError) { setError(signOutError instanceof Error ? signOutError.message : 'No se pudo cerrar la sesión.'); }
    finally { setBusy(false); }
  }

  function openApp(app: PortalApp) {
    sessionStorage.setItem('territorios:selectedApp', app.id);
    window.location.assign('/la-mesa');
  }

  if (!authReady) return <main className="access-page"><div className="access-loading"><LoaderCircle size={22} className="access-spin"/> Comprobando la sesión</div></main>;

  return <main className="access-page">
    <div className="access-topline"><a href="/acceso" className="access-wordmark"><span><Globe2 size={21}/></span><b>Territorios</b></a><span className="access-project"><i/> Firebase · La Mesa</span></div>
    <section className="access-card">
      <div className="access-card-mark"><ShieldCheck size={25}/></div>
      {!user ? <>
        <div className="access-eyebrow">MESA DE LOS SANTOS · SANTANDER</div>
        <h1>Inicia sesión</h1>
        <p>Usa tu cuenta de Google para abrir la aplicación territorial de La Mesa.</p>
        {error && <div className="access-error"><CircleAlert size={17}/><span>{error}</span></div>}
        <button className="access-google-button" onClick={() => void startGoogleSession()} disabled={busy}>
          {busy ? <LoaderCircle size={18} className="access-spin"/> : <GoogleMark/>}
          {busy ? 'Conectando…' : 'Continuar con Google'}
        </button>
        <small className="access-footnote">La sesión queda asociada a esta cuenta en este navegador.</small>
      </> : <>
        <div className="access-eyebrow">SESIÓN ACTIVA</div>
        <h1>Elige una aplicación</h1>
        <p>En esta etapa, tu sesión puede abrir una sola app: La Mesa.</p>
        <div className="access-account"><span>{initials(user.displayName || user.email || '')}</span><div><b>{user.displayName || 'Cuenta Google'}</b><small>{user.email}</small></div><button aria-label="Cambiar cuenta" title="Cambiar cuenta" onClick={() => void switchAccount()} disabled={busy}><LogOut size={16}/></button></div>
        {error && <div className="access-error"><CircleAlert size={17}/><span>{error}</span></div>}
        {appsLoading ? <div className="access-loading"><LoaderCircle size={18} className="access-spin"/> Consultando Firestore de La Mesa…</div> : apps.length ? <div className="access-app-list" aria-label="Aplicaciones disponibles">{apps.map(app => <button className="access-app-card" key={app.id} onClick={() => openApp(app)}><span className="access-app-icon"><Globe2 size={22}/></span><span className="access-app-copy"><b>{app.name}</b><small>{app.territory}</small><em>{app.status}</em></span><span className="access-app-arrow"><ArrowRight size={18}/></span></button>)}</div> : <div className="access-empty">No hay aplicaciones disponibles para esta sesión. Verifica que exista <b>adminApps/la-mesa</b> en Firebase.</div>}
        {user.email?.toLowerCase() === ABSOLUTE_ADMIN_EMAIL && <a className="access-admin-link" href="/admin"><ShieldCheck size={15}/> Abrir administración</a>}
        <button className="access-switch-account" onClick={() => void switchAccount()} disabled={busy}>Usar otra cuenta</button>
      </>}
    </section>
    <footer className="access-footer">Acceso seguro con Google · Aplicaciones y territorios cargados desde Firebase</footer>
  </main>;
}

function initials(value: string): string { return value.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map(part => part[0]?.toUpperCase()).join('') || 'U'; }

function loginErrorMessage(error: unknown): string {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  const map: Record<string, string> = {
    'auth/unauthorized-domain': 'Este dominio no está autorizado en Firebase Authentication.',
    'auth/operation-not-allowed': 'Google debe estar habilitado como proveedor en Firebase Authentication.',
    'auth/popup-blocked': 'El navegador bloqueó la ventana de Google. Permite ventanas emergentes para este sitio.',
    'auth/popup-closed-by-user': 'Se cerró la ventana de Google antes de completar el acceso.',
    'auth/network-request-failed': 'No se pudo conectar con Firebase. Revisa la conexión e inténtalo de nuevo.',
  };
  return map[code] || (error instanceof Error ? error.message : 'No se pudo iniciar sesión.');
}

function GoogleMark() { return <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3A12 12 0 1 1 32 15.1l5.7-5.7A20 20 0 1 0 44 24c0-1.2-.1-2.3-.4-3.5Z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8A12 12 0 0 1 32 15l5.7-5.7A20 20 0 0 0 6.3 14.7Z"/><path fill="#4CAF50" d="M24 44a20 20 0 0 0 13.5-5.2l-6.2-5.2A12 12 0 0 1 12.8 28l-6.5 5A20 20 0 0 0 24 44Z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3a12 12 0 0 1-4.1 5.6l6.2 5.2A20 20 0 0 0 44 24c0-1.2-.1-2.3-.4-3.5Z"/></svg>; }
