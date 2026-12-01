import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from './firebase';

export const ABSOLUTE_ADMIN_EMAIL = 'danielalejandro80vj@gmail.com';
export type AdminFeature = { id: string; name: string; enabled: boolean };
export type AdminApp = { id: string; name: string; territory: string; status: string; features: AdminFeature[]; updatedAt?: unknown };
export type AdminMembership = { email: string; appId: string; status: 'active' | 'disabled'; createdAt?: unknown; createdBy?: string };
export type AdminEvent = { id: string; actorUid: string; actorEmail: string; action: string; detail: string; appId: string; appName: string; createdAt?: unknown };

export const seededApps: Omit<AdminApp, 'id'>[] = [
  { name: 'La Mesa', territory: 'La Mesa · Santander', status: 'Operativa', features: [
    { id: 'map', name: 'Mapa territorial', enabled: true }, { id: 'search', name: 'Búsqueda de lugares', enabled: true }, { id: 'directions', name: 'Rutas y navegación', enabled: true }, { id: 'layers', name: 'Capas del mapa', enabled: true }, { id: 's13', name: 'Registro S-13', enabled: true }, { id: 'territories', name: 'Territorios y sectores', enabled: true }, { id: 'students', name: 'Puntos de estudiantes', enabled: true }, { id: 'reports', name: 'Informes y exportación', enabled: true }, { id: 'offline', name: 'Trabajo sin conexión', enabled: true }, { id: 'refresh', name: 'Actualizar datos del mapa', enabled: true },
  ] },
  { name: 'FortulTer', territory: 'El Progreso · Fortul', status: 'En preparación', features: [
    { id: 'map', name: 'Mapa territorial', enabled: true }, { id: 'search', name: 'Búsqueda de lugares', enabled: true }, { id: 'directions', name: 'Rutas y navegación', enabled: true }, { id: 'layers', name: 'Capas del mapa', enabled: true }, { id: 's13', name: 'Registro S-13', enabled: true }, { id: 'territories', name: 'Territorios y sectores', enabled: true }, { id: 'students', name: 'Puntos de estudiantes', enabled: true }, { id: 'reports', name: 'Informes y exportación', enabled: true }, { id: 'offline', name: 'Trabajo sin conexión', enabled: true }, { id: 'refresh', name: 'Actualizar datos del mapa', enabled: true },
  ] },
  { name: 'Territorio Saravena', territory: 'Saravena · Arauca', status: 'Operativa', features: [
    { id: 'map', name: 'Mapa territorial', enabled: true }, { id: 'search', name: 'Búsqueda de lugares', enabled: true }, { id: 'directions', name: 'Rutas y navegación', enabled: true }, { id: 'layers', name: 'Capas del mapa', enabled: true }, { id: 's13', name: 'Registro S-13', enabled: true }, { id: 'territories', name: 'Territorios y sectores', enabled: true }, { id: 'students', name: 'Puntos de estudiantes', enabled: true }, { id: 'reports', name: 'Informes y exportación', enabled: true }, { id: 'offline', name: 'Trabajo sin conexión', enabled: true }, { id: 'refresh', name: 'Actualizar datos del mapa', enabled: true },
  ] },
];

const appsCollection = collection(db, 'adminApps');
const membersCollection = collection(db, 'adminDirectory');
const auditCollection = collection(db, 'adminAudit');

export function isAbsoluteAdmin(user: User): boolean {
  return user.emailVerified && user.email?.toLowerCase() === ABSOLUTE_ADMIN_EMAIL;
}

export async function loadAdminAccess(user: User): Promise<{ role: 'absolute' | 'app'; apps: AdminApp[]; membership?: AdminMembership; members: AdminMembership[] }> {
  if (isAbsoluteAdmin(user)) {
    await Promise.all(seededApps.map(async app => {
      const id = app.name === 'La Mesa' ? 'la-mesa' : app.name === 'FortulTer' ? 'fortulter' : 'saravena';
      const ref = doc(appsCollection, id);
      const existing = await getDoc(ref);
      if (!existing.exists()) await setDoc(ref, { ...app, updatedAt: serverTimestamp() });
    }));
    const [freshApps, members] = await Promise.all([getDocs(appsCollection), getDocs(membersCollection)]);
    await writeAdminEvent('Inició sesión en la consola', 'Acceso absoluto', '__global__', 'Todas las apps');
    return {
      role: 'absolute',
      apps: freshApps.docs.map(item => ({ ...item.data(), id: item.id }) as AdminApp),
      members: members.docs.map(item => ({ ...item.data() }) as AdminMembership),
    };
  }

  if (!user.emailVerified || !user.email) throw new Error('Esta cuenta no tiene un correo verificado.');
  const memberSnapshot = await getDoc(doc(membersCollection, user.email.toLowerCase()));
  if (!memberSnapshot.exists()) throw new Error('Esta cuenta no tiene acceso asignado a una aplicación.');
  const membership = memberSnapshot.data() as AdminMembership;
  if (membership.status !== 'active') throw new Error('El acceso de esta cuenta está desactivado.');
  const appSnapshot = await getDoc(doc(appsCollection, membership.appId));
  if (!appSnapshot.exists()) throw new Error('La aplicación asignada no está disponible.');
  const app = { ...appSnapshot.data(), id: appSnapshot.id } as AdminApp;
  await writeAdminEvent('Inició sesión en la consola', 'Abrió la administración de su app', app.id, app.name);
  return { role: 'app', apps: [app], membership, members: [membership] };
}

export async function createAdminApp(app: Omit<AdminApp, 'id'>): Promise<AdminApp> {
  const ref = await addDoc(appsCollection, { ...app, updatedAt: serverTimestamp() });
  await writeAdminEvent('Creó una aplicación', app.territory, ref.id, app.name);
  return { ...app, id: ref.id };
}

export async function updateAppFeatures(app: AdminApp, features: AdminFeature[]): Promise<void> {
  await updateDoc(doc(appsCollection, app.id), { features, updatedAt: serverTimestamp() });
  const changed = features.find((feature, index) => feature.enabled !== app.features[index]?.enabled);
  if (changed) {
    try { await writeAdminEvent(changed.enabled ? 'Activó una opción' : 'Ocultó una opción', changed.name, app.id, app.name); }
    catch (error) { console.warn('La opción se guardó, pero no se pudo registrar la auditoría:', error); }
  }
}

export async function assignAppAdmin(email: string, app: AdminApp): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase();
  if (app.id !== 'la-mesa') throw new Error('En esta etapa, las cuentas solo se pueden asignar a la app de La Mesa.');
  const ref = doc(membersCollection, normalizedEmail);
  const existing = await getDoc(ref);
  if (existing.exists() && (existing.data() as AdminMembership).status === 'active') {
    if ((existing.data() as AdminMembership).appId !== app.id) throw new Error('Este correo ya administra otra aplicación.');
    throw new Error('Este correo ya está asignado a esta aplicación.');
  }
  await setDoc(ref, { email: normalizedEmail, appId: app.id, status: 'active', createdAt: serverTimestamp(), createdBy: auth.currentUser?.uid ?? '' });
  await writeAdminEvent('Asignó un administrador', normalizedEmail, app.id, app.name);
}

export async function disableAppAdmin(email: string, app: AdminApp): Promise<void> {
  await updateDoc(doc(membersCollection, email.toLowerCase()), { status: 'disabled' });
  await writeAdminEvent('Desactivó un administrador', email, app.id, app.name);
}

export async function loadAdminEvents(role: 'absolute' | 'app', appId?: string): Promise<AdminEvent[]> {
  const eventsQuery = role === 'absolute'
    ? query(auditCollection)
    : query(auditCollection, where('appId', '==', appId));
  const snapshot = await getDocs(eventsQuery);
  return snapshot.docs.map(item => ({ ...item.data(), id: item.id }) as AdminEvent)
    .sort((a, b) => timeValue(b.createdAt) - timeValue(a.createdAt)).slice(0, 50);
}

export async function writeAdminEvent(action: string, detail: string, appId: string, appName: string): Promise<void> {
  const user = auth.currentUser;
  if (!user?.email) throw new Error('La sesión terminó. Vuelve a iniciar sesión.');
  await addDoc(auditCollection, { actorUid: user.uid, actorEmail: user.email, action, detail, appId, appName, createdAt: serverTimestamp() });
}

function timeValue(value: unknown): number {
  if (value && typeof value === 'object' && 'toMillis' in value && typeof value.toMillis === 'function') return value.toMillis();
  return 0;
}
