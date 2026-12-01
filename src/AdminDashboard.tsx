import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { Activity, Bell, ChevronRight, ClipboardList, ExternalLink, Eye, FileText, Globe2, LayoutDashboard, LoaderCircle, LockKeyhole, Map, Menu, Plus, Search, ShieldCheck, Smartphone, ToggleLeft, Users, X } from 'lucide-react';
import { auth, googleProvider } from './services/firebase';
import { ABSOLUTE_ADMIN_EMAIL, assignAppAdmin, createAdminApp, disableAppAdmin, loadAdminAccess, loadAdminEvents, updateAppFeatures } from './services/adminService';
import type { AdminApp, AdminEvent, AdminFeature, AdminMembership } from './services/adminService';
import AdminS13Workspace from './components/AdminS13Workspace';
import './admin.css';

type Section = 'Resumen' | 'Aplicaciones' | 'Web La Mesa' | 'S-13' | 'Administradores' | 'Uso y actividad';
type AccessRole = 'absolute' | 'app';
const sections: { name: Section; icon: typeof LayoutDashboard }[] = [{ name: 'Resumen', icon: LayoutDashboard }, { name: 'Aplicaciones', icon: Globe2 }, { name: 'Web La Mesa', icon: Eye }, { name: 'S-13', icon: ClipboardList }, { name: 'Administradores', icon: Users }, { name: 'Uso y actividad', icon: Activity }];
const featureDescriptions: Record<string, string> = {
  map: 'Mapa principal de Mesa de los Santos y sus capas territoriales.',
  search: 'Campo para encontrar lugares y ubicaciones en el mapa.',
  directions: 'Rutas, indicaciones y salidas para predicar.',
  layers: 'Selector de estilo del mapa y controles de vías.',
  s13: 'Registro de asignaciones y edición de subterritorios completados.',
  territories: 'Estadísticas, sectores y navegación por territorios.',
  students: 'Modo de estudiantes y sus marcas en el mapa.',
  reports: 'Descarga de la planilla S-13.',
  offline: 'Aviso de conexión y preparación de datos sin conexión.',
  refresh: 'Control para descargar de nuevo los datos del mapa.',
};

export default function AdminDashboard() {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<AccessRole | null>(null);
  const [apps, setApps] = useState<AdminApp[]>([]);
  const [members, setMembers] = useState<AdminMembership[]>([]);
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [authState, setAuthState] = useState<'checking' | 'signed-out' | 'loading' | 'ready' | 'denied' | 'error'>('checking');
  const [authMessage, setAuthMessage] = useState('');
  const [section, setSection] = useState<Section>('Resumen');
  const [appId, setAppId] = useState('');
  const [filter, setFilter] = useState('');
  const [modal, setModal] = useState<'app' | 'admin' | ''>('');
  const [appName, setAppName] = useState('');
  const [territory, setTerritory] = useState('');
  const [email, setEmail] = useState('');
  const [adminAppId, setAdminAppId] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const old = { htmlTouch: html.style.touchAction, bodyTouch: body.style.touchAction, bodyOverflow: body.style.overflow };
    html.style.touchAction = 'pan-y'; body.style.touchAction = 'pan-y'; body.style.overflow = 'hidden';
    return () => { html.style.touchAction = old.htmlTouch; body.style.touchAction = old.bodyTouch; body.style.overflow = old.bodyOverflow; };
  }, []);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async nextUser => {
      if (!active) return;
      setUser(nextUser);
      setRole(null);
      if (!nextUser) { setApps([]); setMembers([]); setEvents([]); setAuthMessage(''); setAuthState('signed-out'); return; }
      setAuthState('loading'); setAuthMessage('');
      try {
        const access = await loadAdminAccess(nextUser);
        let audit: AdminEvent[] = [];
        try {
          audit = await loadAdminEvents(access.role, access.role === 'app' ? access.apps[0]?.id : undefined);
        } catch (error) {
          setAuthMessage(adminErrorMessage(error, 'audit'));
        }
        if (!active) return;
        setRole(access.role); setApps(access.apps); setMembers(access.members); setEvents(audit); setAuthState('ready');
        if (access.role === 'app') { setSection('Resumen'); setAppId(access.apps[0]?.id ?? ''); }
      } catch (error) {
        if (!active) return;
        setApps([]); setMembers([]); setEvents([]); setAuthMessage(adminErrorMessage(error));
        setAuthState(error instanceof Error && /no tiene acceso|desactivado|no está disponible|correo verificado/i.test(error.message) ? 'denied' : 'error');
      }
    });
    return () => { active = false; unsubscribe(); };
  }, []);

  const selected = apps.find(app => app.id === appId) ?? apps[0];
  const laMesaApp = apps.find(app => app.id === 'la-mesa');
  const visibleApps = useMemo(() => apps.filter(app => `${app.name} ${app.territory}`.toLowerCase().includes(filter.toLowerCase())), [apps, filter]);
  const activeFeatureCount = apps.reduce((sum, app) => sum + app.features.filter(item => item.enabled).length, 0);
  const featureCount = apps.reduce((sum, app) => sum + app.features.length, 0);
  const assignments = useMemo(() => members.filter(member => member.status === 'active').map(member => ({ member, app: apps.find(app => app.id === member.appId) })).filter((item): item is { member: AdminMembership; app: AdminApp } => Boolean(item.app)), [apps, members]);
  const absolute = role === 'absolute';

  const refreshAudit = async (currentRole = role, currentAppId = selected?.id) => {
    if (!currentRole) return;
    try { setEvents(await loadAdminEvents(currentRole, currentRole === 'app' ? currentAppId : undefined)); } catch (error) { setAuthMessage(adminErrorMessage(error, 'audit')); }
  };
  const go = (value: Section) => { setSection(value); if (role === 'absolute') setAppId(''); setMobileNav(false); };

  const signIn = async () => {
    setBusy(true); setAuthMessage('');
    googleProvider.setCustomParameters({ prompt: 'select_account' });
    try { await signInWithPopup(auth, googleProvider); }
    catch (error) { setAuthMessage(authErrorMessage(error)); }
    finally { setBusy(false); }
  };

  const createApp = async (event: FormEvent) => {
    event.preventDefault(); if (!appName.trim() || !territory.trim()) { setFormError('Completa el nombre y el territorio.'); return; }
    setBusy(true); setFormError('');
    try { const created = await createAdminApp({ name: appName.trim(), territory: territory.trim(), status: 'En preparación', features: defaultFeatures() }); setApps(current => [...current, created]); setAppId(created.id); setSection('Aplicaciones'); setAppName(''); setTerritory(''); setModal(''); await refreshAudit('absolute'); }
    catch (error) { setFormError(adminErrorMessage(error)); }
    finally { setBusy(false); }
  };

  const toggleFeature = async (id: string) => {
    if (!selected) return;
    const nextFeatures: AdminFeature[] = selected.features.map(feature => feature.id === id ? { ...feature, enabled: !feature.enabled } : feature);
    setBusy(true); setAuthMessage('');
    try { await updateAppFeatures(selected, nextFeatures); setApps(current => current.map(app => app.id === selected.id ? { ...app, features: nextFeatures } : app)); await refreshAudit(role, selected.id); }
    catch (error) { setAuthMessage(adminErrorMessage(error)); }
    finally { setBusy(false); }
  };

  const toggleLaMesaFeature = async (id: string) => {
    if (!laMesaApp) return;
    const nextFeatures = laMesaApp.features.map(feature => feature.id === id ? { ...feature, enabled: !feature.enabled } : feature);
    setBusy(true); setAuthMessage('');
    try {
      await updateAppFeatures(laMesaApp, nextFeatures);
      setApps(current => current.map(app => app.id === laMesaApp.id ? { ...app, features: nextFeatures } : app));
      await refreshAudit('absolute', laMesaApp.id);
    } catch (error) { setAuthMessage(adminErrorMessage(error)); }
    finally { setBusy(false); }
  };

  const addAdmin = async (event: FormEvent) => {
    event.preventDefault(); const value = email.trim().toLowerCase(); const target = apps.find(app => app.id === adminAppId);
    if (!value.includes('@') || !target) { setFormError('Ingresa un correo válido y selecciona una app.'); return; }
    if (value === ABSOLUTE_ADMIN_EMAIL) { setFormError('Esta cuenta ya tiene acceso absoluto.'); return; }
    setBusy(true); setFormError('');
    try { await assignAppAdmin(value, target); setMembers(current => [...current.filter(member => member.email !== value), { email: value, appId: target.id, status: 'active' }]); setEmail(''); setModal(''); await refreshAudit('absolute'); }
    catch (error) { setFormError(adminErrorMessage(error)); }
    finally { setBusy(false); }
  };

  const disableAdmin = async (member: AdminMembership, app: AdminApp) => {
    if (!window.confirm(`¿Desactivar el acceso de ${member.email} a ${app.name}?`)) return;
    setBusy(true);
    try { await disableAppAdmin(member.email, app); setMembers(current => current.map(item => item.email === member.email ? { ...item, status: 'disabled' } : item)); await refreshAudit('absolute'); }
    catch (error) { setAuthMessage(adminErrorMessage(error)); }
    finally { setBusy(false); }
  };

  if (authState === 'checking' || authState === 'loading') return <div className="admin-auth-shell"><div className="admin-auth-card"><span className="admin-auth-mark"><LoaderCircle size={23} className="admin-spinner"/></span><h1>{authState === 'checking' ? 'Comprobando sesión' : 'Validando permisos'}</h1><p>Consultando el acceso seguro del panel.</p></div></div>;
  if (authState !== 'ready') return <div className="admin-auth-shell"><section className="admin-auth-card"><span className="admin-auth-mark"><ShieldCheck size={24}/></span><div className="admin-eyebrow">TERRITORIOS · ADMIN</div><h1>{authState === 'signed-out' ? 'Inicia sesión' : authState === 'denied' ? 'Acceso no asignado' : 'No se pudo abrir el panel'}</h1><p>{authState === 'signed-out' ? 'Elige tu cuenta Google verificada. Para el acceso absoluto, selecciona danielalejandro80vj@gmail.com.' : authMessage || 'Revisa la conexión con Firebase e inténtalo otra vez.'}</p>{authState === 'signed-out' && authMessage && <div className="admin-auth-error" role="alert">{authMessage}</div>}{authState === 'signed-out' ? <button className="admin-primary admin-auth-button" onClick={signIn} disabled={busy}>{busy ? <LoaderCircle size={17} className="admin-spinner"/> : <GoogleMark/>}{busy ? 'Conectando…' : 'Continuar con Google'}</button> : <div className="admin-auth-actions">{user && <button className="admin-secondary" onClick={() => void signOut(auth)}>Usar otra cuenta</button>}<button className="admin-primary" onClick={() => { setAuthState(user ? 'loading' : 'signed-out'); if (user) void loadAdminAccess(user).then(access => { setRole(access.role); setApps(access.apps); setMembers(access.members); setAuthState('ready'); }).catch(error => { setAuthMessage(adminErrorMessage(error)); setAuthState('error'); }); }}>Reintentar</button></div>}</section></div>;

  const ownedSections = absolute ? sections : sections.filter(item => item.name === 'Resumen' || item.name === 'Aplicaciones' || item.name === 'Uso y actividad' || (selected?.id === 'la-mesa' && (item.name === 'Web La Mesa' || item.name === 'S-13')));
  const activeCount = selected?.features.filter(feature => feature.enabled).length ?? 0;
  const today = new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date()).toUpperCase();
  const displayEvents = absolute ? events : events.filter(event => event.appId === selected?.id);

  return <div className="admin-shell">
    {mobileNav && <button className="admin-scrim" aria-label="Cerrar menú" onClick={() => setMobileNav(false)} />}
    <aside className={`admin-sidebar ${mobileNav ? 'admin-sidebar--open' : ''}`}><a className="admin-brand" href="/"><span className="admin-brand__mark"><Globe2 size={21}/></span><span>territorios.<small>LA MESA · ADMIN</small></span></a><label className="admin-nav-label">{absolute ? 'PLATAFORMA' : 'TU APLICACIÓN'}</label><nav>{ownedSections.map(item => <button key={item.name} className={`admin-nav-item ${section === item.name ? 'active' : ''}`} onClick={() => go(item.name)}><item.icon size={18}/>{item.name === 'Administradores' ? 'Cuentas y territorio' : absolute || item.name !== 'Resumen' ? item.name : selected?.name}{item.name === 'Aplicaciones' && absolute && <span>{apps.length}</span>}</button>)}</nav><div className="admin-sidebar-bottom"><div className="admin-security"><ShieldCheck size={19}/><span><b>{absolute ? 'Acceso global' : 'Acceso por app'}</b><small>{absolute ? 'Administrador absoluto' : selected?.name}</small></span></div><div className="admin-user"><span className="admin-avatar">{initials(user?.email ?? '')}</span><span><b>{user?.displayName ?? user?.email}</b><small>{absolute ? 'Administrador absoluto' : 'Administrador de app'}</small></span><button className="admin-signout" title="Cerrar sesión" aria-label="Cerrar sesión" onClick={() => void signOut(auth)}><X size={15}/></button></div></div></aside>
    <main className="admin-main"><header className="admin-topbar"><button className="admin-menu" aria-label="Abrir menú" onClick={() => setMobileNav(true)}><Menu size={19}/></button><div className="admin-crumb">Mesa de los Santos <ChevronRight size={14}/><b>{section}</b>{appId && absolute && <><ChevronRight size={14}/><b>{selected?.name}</b></>}</div><div className="admin-top-actions"><span className="admin-live"><i/>Firebase</span><button className="admin-bell" aria-label="Actividad reciente" onClick={() => go('Uso y actividad')}><Bell size={18}/></button><a className="admin-view-app" href="/"><ExternalLink size={15}/> Ver app</a></div></header>
      <div className="admin-content"><div className="admin-live-note"><ShieldCheck size={15}/><span><b>Sesión segura.</b> Opciones y accesos guardados en Firebase; los permisos se vuelven a validar en Firestore.</span></div>{authMessage && <div className="admin-inline-error" role="alert">{authMessage}<button onClick={() => setAuthMessage('')} aria-label="Cerrar aviso"><X size={15}/></button></div>}
        {section === 'Resumen' && <><div className="admin-heading"><div><div className="admin-eyebrow">{absolute ? 'CONSOLA GLOBAL' : selected?.name.toUpperCase()} <span>·</span> {today}</div><h1>{absolute ? 'Centro de control' : selected?.name}</h1><p>{absolute ? 'Aplicaciones, opciones y actividad administrativa en un solo lugar.' : `Configuración y actividad de ${selected?.territory}.`}</p></div>{absolute && <button className="admin-primary" onClick={() => { setFormError(''); setModal('app'); }}><Plus size={16}/> Nueva aplicación</button>}</div><div className={`admin-stats ${absolute ? '' : 'admin-stats-3'}`}><Stat icon={Globe2} label={absolute ? 'Aplicaciones' : 'Territorio'} value={absolute ? String(apps.length).padStart(2,'0') : '01'} caption={absolute ? 'Todas bajo tu control' : selected?.territory ?? ''}/><Stat icon={ToggleLeft} label="Opciones activas" value={absolute ? `${activeFeatureCount}/${featureCount}` : `${activeCount}/${selected?.features.length ?? 0}`} caption={`${Math.round((absolute ? activeFeatureCount / Math.max(featureCount,1) : activeCount / Math.max(selected?.features.length ?? 1,1))*100)}% visibles`}/><Stat icon={absolute ? Users : Activity} label={absolute ? 'Administradores' : 'Actividad registrada'} value={absolute ? String(assignments.length+1).padStart(2,'0') : String(displayEvents.length).padStart(2,'0')} caption={absolute ? '1 absoluto · resto por app' : 'Eventos administrativos'} />{absolute && <Stat icon={Activity} label="Actividad registrada" value={String(events.length).padStart(2,'0')} caption="Eventos guardados en Firebase"/>}</div><div className="admin-section-title"><div><h2>{absolute ? 'Aplicaciones' : 'Configuración de la app'}</h2><p>{absolute ? 'Gestiona módulos y administradores por aplicación.' : 'Controla qué opciones están visibles para esta aplicación.'}</p></div>{absolute && <button className="admin-link" onClick={() => go('Aplicaciones')}>Ver todas <ChevronRight size={15}/></button>}</div><div className="admin-app-grid">{(absolute ? apps.slice(0,3) : apps).map(app => <AppCard key={app.id} app={app} adminCount={members.filter(member => member.appId === app.id && member.status === 'active').length} onClick={() => { setSection('Aplicaciones'); setAppId(app.id); }}/>)}</div><div className="admin-lower"><section className="admin-card"><div className="admin-section-title"><div><h2>Actividad reciente</h2><p>Acciones registradas en Firebase.</p></div></div><Audit events={displayEvents.slice(0,4)}/></section><section className="admin-card admin-owner-card"><ShieldCheck size={20}/><h3>{absolute ? 'Tu acceso absoluto' : 'Alcance de tu cuenta'}</h3><p>{absolute ? 'Solo esta cuenta puede administrar toda la plataforma.' : 'Esta cuenta únicamente puede cambiar la configuración de la app asignada.'}</p><strong>{user?.email}</strong><small>{absolute ? 'Administrador absoluto' : 'Administrador de app'}</small>{absolute && <button className="admin-secondary" onClick={() => go('Administradores')}>Administrar accesos <ChevronRight size={14}/></button>}</section></div></>}
        {section === 'Aplicaciones' && <><div className="admin-heading"><div><div className="admin-eyebrow">GESTIÓN · ALCANCE POR APP</div><h1>{appId ? selected?.name : 'Aplicaciones'}</h1><p>{appId ? `Configura las opciones de ${selected?.territory}.` : 'Cada app tiene su propia configuración y administrador.'}</p></div><div className="admin-heading-actions">{appId && absolute && <button className="admin-secondary" onClick={() => setAppId('')}>Todas las apps</button>}{absolute && <button className="admin-primary" onClick={() => { setFormError(''); setModal('app'); }}><Plus size={16}/> Nueva aplicación</button>}</div></div>{!appId && absolute ? <><div className="admin-toolbar"><div className="admin-search"><Search size={17}/><input value={filter} onChange={event => setFilter(event.target.value)} placeholder="Buscar app o territorio" aria-label="Buscar aplicaciones"/></div><span>{visibleApps.length} aplicaciones</span></div><div className="admin-app-grid">{visibleApps.map(app => <AppCard key={app.id} app={app} adminCount={members.filter(member => member.appId === app.id && member.status === 'active').length} onClick={() => setAppId(app.id)}/>)}</div></> : selected && <div className="admin-config-layout"><section><div className="admin-location"><Globe2 size={19}/><span><b>{selected.territory}</b><small>{selected.features.filter(item => item.enabled).length} opciones visibles · Firebase</small></span><span className="admin-badge">{selected.status}</span></div>{[['Mapa',0,4],['Gestión',4,8],['Sistema',8,10]].map(([group,start,end]) => <div className="admin-feature-group" key={String(group)}><h2>{String(group)}</h2><div className="admin-feature-list">{selected.features.slice(Number(start),Number(end)).map(feature => <FeatureRow key={feature.id} feature={feature} disabled={busy} onToggle={() => void toggleFeature(feature.id)}/>)}</div></div>)}</section>{absolute && <aside className="admin-card"><Users size={19}/><h3>Administrador de esta app</h3><p>Su acceso queda limitado a esta aplicación.</p>{members.filter(member => member.appId === selected.id && member.status === 'active').length ? members.filter(member => member.appId === selected.id && member.status === 'active').map(member => <div className="admin-assigned" key={member.email}><span className="admin-avatar">{initials(member.email)}</span><b>{member.email}</b></div>) : <p>Aún no hay administrador asignado.</p>}<button className="admin-secondary full" onClick={() => { setAdminAppId(selected.id); setFormError(''); setModal('admin'); }}><Plus size={15}/> Asignar administrador</button></aside>}</div>}</>}
        {section === 'Web La Mesa' && (absolute || selected?.id === 'la-mesa') && <><div className="admin-heading"><div><div className="admin-eyebrow">CONTROL EN VIVO · LA MESA</div><h1>Opciones de la web</h1><p>Activa o retira módulos de la web. Los cambios se reflejan en los navegadores conectados.</p></div><span className="admin-live"><i/> Configuración compartida</span></div><div className="admin-web-summary"><Globe2 size={22}/><div><b>Mesa de los Santos</b><small>{laMesaApp?.territory ?? 'La Mesa · Santander'} · {laMesaApp?.features.filter(feature => feature.enabled).length ?? 0} de 10 opciones visibles</small></div><a className="admin-secondary" href="/" target="_blank" rel="noreferrer"><ExternalLink size={14}/> Abrir web</a></div><div className="admin-web-feature-list">{laMesaApp?.features.map(feature => <div className="admin-web-feature" key={feature.id}><div className="admin-web-feature-icon"><FeatureIcon id={feature.id}/></div><div className="admin-web-feature-copy"><b>{feature.name}</b><small>{featureDescriptions[feature.id] ?? 'Opción de la web de La Mesa.'}</small></div><button className={`admin-switch ${feature.enabled ? 'on' : ''}`} role="switch" aria-checked={feature.enabled} aria-label={`${feature.enabled ? 'Ocultar' : 'Mostrar'} ${feature.name} en la web`} disabled={busy} onClick={() => void toggleLaMesaFeature(feature.id)}><i/></button></div>)}</div>{!laMesaApp && <div className="admin-empty">No se encontró la configuración de La Mesa en Firebase.</div>}<div className="admin-web-note"><ShieldCheck size={16}/><span>La web consulta esta configuración de Firebase y se actualiza en tiempo real.</span></div></>}
        {section === 'S-13' && (absolute || selected?.id === 'la-mesa') && <AdminS13Workspace/>}
        {section === 'Administradores' && absolute && <><div className="admin-heading"><div><div className="admin-eyebrow">PERMISOS · ALCANCE DE CUENTAS</div><h1>Cuentas y territorio</h1><p>Asigna cada correo a una app. Al iniciar sesión, abrirá automáticamente el admin de ese territorio.</p></div><button className="admin-primary" onClick={() => { setAdminAppId(''); setFormError(''); setModal('admin'); }}><Plus size={16}/> Asignar correo</button></div><div className="admin-role-banner"><ShieldCheck size={21}/><span><b>Administrador absoluto</b><small>Acceso global reservado para {ABSOLUTE_ADMIN_EMAIL}</small></span><span className="admin-badge">Cuenta principal</span></div><section className="admin-card"><div className="admin-section-title"><div><h2>Acceso por aplicación</h2><p>Desactivar conserva el historial y corta el acceso inmediatamente.</p></div></div><div className="admin-table-wrap"><table><thead><tr><th>CUENTA</th><th>ROL</th><th>ALCANCE</th><th>ESTADO</th><th/></tr></thead><tbody><tr><td><b>{ABSOLUTE_ADMIN_EMAIL}</b></td><td>Administrador absoluto</td><td>Todas las apps</td><td>Activo</td><td><LockKeyhole size={15}/></td></tr>{members.map(member => <tr key={member.email}><td><b>{member.email}</b></td><td>Administrador</td><td>{apps.find(app => app.id === member.appId)?.territory ?? member.appId}</td><td>{member.status === 'active' ? 'Activo' : 'Desactivado'}</td><td>{member.status === 'active' && <button aria-label={`Desactivar ${member.email}`} onClick={() => { const app = apps.find(item => item.id === member.appId); if (app) void disableAdmin(member, app); }}><X size={15}/></button>}</td></tr>)}</tbody></table>{!members.length && <div className="admin-empty">Todavía no has asignado otros administradores.</div>}</div></section></>}
        {section === 'Uso y actividad' && <><div className="admin-heading"><div><div className="admin-eyebrow">OBSERVABILIDAD · AUDITORÍA</div><h1>Uso y actividad</h1><p>Acciones administrativas registradas desde que el panel se conectó a Firebase.</p></div><button className="admin-secondary" onClick={() => void refreshAudit()}>Actualizar</button></div><div className="admin-stats admin-stats-3"><Stat icon={Eye} label="Opciones visibles" value={String(absolute ? activeFeatureCount : activeCount)} caption={`de ${absolute ? featureCount : selected?.features.length ?? 0} opciones`}/><Stat icon={Users} label="Cuentas con alcance" value={absolute ? String(assignments.length+1) : '1'} caption={absolute ? 'cuentas autorizadas' : 'tu cuenta en esta app'}/><Stat icon={Activity} label="Eventos de auditoría" value={String(displayEvents.length)} caption="guardados en Firebase"/></div><section className="admin-card"><div className="admin-section-title"><div><h2>Registro de actividad</h2><p>Quién hizo qué, en cuál aplicación y cuándo.</p></div></div><Audit events={displayEvents}/></section></>}
        <footer className="admin-footer">Territorios · Consola administrativa <span>Permisos verificados por Firestore <LockKeyhole size={13}/></span></footer>
      </div></main>
      {modal && <div className="admin-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setModal(''); }}><form className="admin-modal" onSubmit={modal === 'app' ? createApp : addAdmin}><button type="button" className="admin-modal-close" aria-label="Cerrar" onClick={() => setModal('')}><X size={18}/></button><div className="admin-modal-icon"><ShieldCheck size={20}/></div><h2>{modal === 'app' ? 'Registrar aplicación' : 'Asignar correo a un territorio'}</h2><p>{modal === 'app' ? 'Añade una app a la consola global.' : 'Al iniciar sesión con ese correo verificado, se abrirá el admin de la app elegida.'}</p>{modal === 'app' ? <><label>Nombre de la app<input autoFocus value={appName} onChange={event => setAppName(event.target.value)} placeholder="Ej. Territorio Arauca"/></label><label>Territorio asociado<input value={territory} onChange={event => setTerritory(event.target.value)} placeholder="Ej. Arauca · Colombia"/></label></> : <><label>Correo de Google<input autoFocus type="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="nombre@correo.com"/></label><label>Territorio<select value={adminAppId} onChange={event => setAdminAppId(event.target.value)}><option value="">Seleccionar territorio</option>{apps.filter(app => app.id === 'la-mesa').map(app => <option key={app.id} value={app.id}>{app.name} · {app.territory}</option>)}</select></label><div className="admin-form-hint"><LockKeyhole size={14}/> Esta fase habilita La Mesa. El correo debe coincidir con la cuenta Google verificada.</div></>}{formError && <p className="admin-error" role="alert">{formError}</p>}<div className="admin-modal-actions"><button type="button" className="admin-secondary" onClick={() => setModal('')}>Cancelar</button><button type="submit" className="admin-primary" disabled={busy}>{busy && <LoaderCircle size={15} className="admin-spinner"/>}{modal === 'app' ? 'Crear app' : 'Asignar territorio'}</button></div></form></div>}
  </div>;
}

function Stat({ icon: Icon, label, value, caption }: { icon: typeof Globe2; label: string; value: string; caption: string }) { return <div className="admin-stat"><span><Icon size={18}/></span><label>{label}</label><b>{value}</b><small>{caption}</small></div>; }
function FeatureIcon({ id }: { id: string }) { const icons: Record<string, typeof Globe2> = { map: Map, search: Search, directions: ExternalLink, layers: Eye, s13: ClipboardList, territories: Globe2, students: Users, reports: FileText, offline: Smartphone, refresh: Activity }; const Icon = icons[id] ?? ToggleLeft; return <Icon size={18}/>; }
function AppCard({ app, adminCount, onClick }: { app: AdminApp; adminCount: number; onClick: () => void }) { const count = app.features.filter(feature => feature.enabled).length; return <button className="admin-app-card" onClick={onClick}><div className="admin-app-card-top"><span className="admin-app-icon"><Globe2 size={19}/></span><span className="admin-badge">{app.status}</span></div><b>{app.name}</b><small>{app.territory}</small><div className="admin-app-meta"><span><Eye size={14}/>{count} de {app.features.length} opciones</span><span><Users size={14}/>{adminCount ? `${adminCount} admin.` : 'Sin admin.'}</span></div></button>; }
function FeatureRow({ feature, disabled, onToggle }: { feature: AdminFeature; disabled: boolean; onToggle: () => void }) { const icons: Record<string, typeof Map> = { s13: ClipboardList, reports: FileText, offline: Smartphone, students: Users, search: Search }; const Icon = icons[feature.id] ?? Map; return <div className={`admin-feature ${feature.enabled ? '' : 'is-hidden'}`}><span className="admin-feature-icon"><Icon size={17}/></span><span><b>{feature.name}</b><small>{feature.enabled ? 'Visible para las cuentas de esta app' : 'Oculta en esta app'}</small></span><button className={`admin-switch ${feature.enabled ? 'on' : ''}`} role="switch" aria-checked={feature.enabled} aria-label={`${feature.enabled ? 'Ocultar' : 'Mostrar'} ${feature.name}`} disabled={disabled} onClick={onToggle}><i/></button></div>; }
function Audit({ events }: { events: AdminEvent[] }) { if (!events.length) return <div className="admin-empty">Aún no hay actividad administrativa guardada.</div>; return <div className="admin-audit">{events.map(event => <div className="admin-audit-row" key={event.id}><span><Activity size={14}/></span><div><b>{event.action}</b><small>{event.actorEmail} · {event.detail}</small></div><em>{event.appName}</em><time>{formatTime(event.createdAt)}</time></div>)}</div>; }
function defaultFeatures(): AdminFeature[] { return [{ id: 'map', name: 'Mapa territorial', enabled: true }, { id: 'search', name: 'Búsqueda de lugares', enabled: true }, { id: 'directions', name: 'Rutas y navegación', enabled: true }, { id: 'layers', name: 'Capas del mapa', enabled: true }, { id: 's13', name: 'Registro S-13', enabled: true }, { id: 'territories', name: 'Territorios y sectores', enabled: true }, { id: 'students', name: 'Puntos de estudiantes', enabled: true }, { id: 'reports', name: 'Informes y exportación', enabled: true }, { id: 'offline', name: 'Trabajo sin conexión', enabled: true }, { id: 'refresh', name: 'Actualizar datos del mapa', enabled: true }]; }
function formatTime(value: unknown): string { if (!value || typeof value !== 'object' || !('toDate' in value) || typeof value.toDate !== 'function') return 'Ahora'; return new Intl.DateTimeFormat('es-CO', { dateStyle: 'short', timeStyle: 'short' }).format(value.toDate()); }
function initials(value: string): string { return value.split(/[\s@._-]+/).filter(Boolean).slice(0,2).map(part => part[0]?.toUpperCase()).join('') || 'AD'; }
function authErrorMessage(error: unknown): string {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  const messages: Record<string, string> = {
    'auth/operation-not-allowed': 'Google no está activado como proveedor. En Firebase Console, ve a Authentication → Sign-in method y habilita Google.',
    'auth/unauthorized-domain': `Firebase rechazó el dominio «${window.location.hostname}». Para desarrollo, abre http://localhost:5173/admin. Para el sitio publicado, agrega ese dominio en Firebase → Authentication → Settings → Authorized domains.`,
    'auth/popup-blocked': 'El navegador bloqueó la ventana de Google. Permite ventanas emergentes para este sitio y vuelve a intentarlo.',
    'auth/popup-closed-by-user': 'La ventana de Google se cerró antes de terminar. Vuelve a abrirla y elige tu cuenta.',
    'auth/cancelled-popup-request': 'Ya había otra ventana de acceso abierta. Ciérrala y vuelve a intentarlo.',
    'auth/network-request-failed': 'No se pudo conectar con Firebase. Revisa tu conexión e inténtalo otra vez.',
    'auth/invalid-api-key': 'La clave de Firebase configurada no es válida para este proyecto.',
    'auth/configuration-not-found': 'Firebase Authentication todavía no está configurado para este proyecto.',
  };
  if (messages[code]) return messages[code];
  const detail = error instanceof Error ? error.message : 'Error sin detalle.';
  return code ? `${detail} (${code})` : detail;
}
function adminErrorMessage(error: unknown, area: 'panel' | 'audit' = 'panel'): string {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  const detail = error instanceof Error ? error.message : '';
  if (code === 'permission-denied' || /missing or insufficient permissions/i.test(detail)) {
    return area === 'audit'
      ? 'El panel abrió, pero Firestore bloqueó la lectura de actividad. Revisa que las reglas publicadas incluyan lectura de adminAudit para el administrador absoluto.'
      : 'Firestore bloqueó el acceso del panel. Revisa que las reglas publicadas incluyan adminApps, adminDirectory y adminAudit para el administrador absoluto.';
  }
  return detail || 'No se pudo validar el acceso con Firebase.';
}
function GoogleMark() { return <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3A12 12 0 1 1 32 15.1l5.7-5.7A20 20 0 1 0 44 24c0-1.2-.1-2.3-.4-3.5Z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8A12 12 0 0 1 32 15l5.7-5.7A20 20 0 0 0 6.3 14.7Z"/><path fill="#4CAF50" d="M24 44a20 20 0 0 0 13.5-5.2l-6.2-5.2A12 12 0 0 1 12.8 28l-6.5 5A20 20 0 0 0 24 44Z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3a12 12 0 0 1-4.1 5.6l6.2 5.2A20 20 0 0 0 44 24c0-1.2-.1-2.3-.4-3.5Z"/></svg>; }
