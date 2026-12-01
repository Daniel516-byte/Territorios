import { db, doc, getDoc } from './firebase';

export interface PortalApp {
  id: 'la-mesa';
  name: string;
  territory: string;
  status: string;
}

export async function loadPortalApps(): Promise<PortalApp[]> {
  // Primera fase: el selector consulta un solo documento y expone únicamente La Mesa.
  const snapshot = await getDoc(doc(db, 'adminApps', 'la-mesa'));
  if (!snapshot.exists()) return [];
  const data = snapshot.data();
  return [{
    id: 'la-mesa',
    name: typeof data.name === 'string' ? data.name : 'La Mesa',
    territory: typeof data.territory === 'string' ? data.territory : 'La Mesa · Santander',
    status: typeof data.status === 'string' ? data.status : 'Operativa',
  }];
}
