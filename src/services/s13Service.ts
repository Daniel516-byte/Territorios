import { db, doc, getDoc, setDoc, onSnapshot } from './firebase';
import type { S13Record } from '../types';

const FIRESTORE_PATH = { collection: 'congregacion', doc: 'la-mesa' };

export interface CustomPin {
  id: string;
  lat: number;
  lng: number;
}

export interface S13Data {
  completedSubIds: number[];
  customPins?: CustomPin[];
  s13Records: Record<string, S13Record>;
  updatedAt?: string;
}

export async function fetchS13Data(): Promise<S13Data | null> {
  try {
    const ref = doc(db, FIRESTORE_PATH.collection, FIRESTORE_PATH.doc);
    const snap = await getDoc(ref);
    if (snap.exists()) return snap.data() as S13Data;
    return null;
  } catch (e) {
    console.warn('Firestore fetch failed:', e);
    return null;
  }
}

export async function saveS13Data(data: Partial<S13Data>): Promise<void> {
  try {
    const ref = doc(db, FIRESTORE_PATH.collection, FIRESTORE_PATH.doc);
    await setDoc(ref, { ...data, updatedAt: new Date().toISOString() }, { merge: true });
  } catch (e) {
    console.warn('Firestore save failed:', e);
  }
}

export function subscribeS13Data(callback: (data: S13Data) => void): () => void {
  const ref = doc(db, FIRESTORE_PATH.collection, FIRESTORE_PATH.doc);
  return onSnapshot(ref, (snap) => {
    if (snap.exists()) callback(snap.data() as S13Data);
  });
}

export function loadLocalS13(): { completedSubIds: number[]; customPins: CustomPin[]; s13Records: Record<string, S13Record> } {
  try {
    const ids = localStorage.getItem('s13_completed_subs');
    const pins = localStorage.getItem('s13_custom_pins');
    const recs = localStorage.getItem('s13_records');
    return {
      completedSubIds: ids ? JSON.parse(ids).map(Number) : [],
      customPins: pins ? JSON.parse(pins) : [],
      s13Records: recs ? JSON.parse(recs) : {},
    };
  } catch {
    return { completedSubIds: [], customPins: [], s13Records: {} };
  }
}

export function saveLocalS13(completedSubIds: number[], customPins: CustomPin[], s13Records: Record<string, S13Record>) {
  localStorage.setItem('s13_completed_subs', JSON.stringify(completedSubIds));
  localStorage.setItem('s13_custom_pins', JSON.stringify(customPins));
  localStorage.setItem('s13_records', JSON.stringify(s13Records));
}
