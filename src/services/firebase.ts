import { initializeApp } from 'firebase/app';
import {
  collection,
  doc,
  getDoc,
  getFirestore,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentSingleTabManager,
  setDoc,
} from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyDN3SGAkHeDOKEBsMUqCP7J3qAT9tEqDKs',
  authDomain: 'territorios-mesa.firebaseapp.com',
  projectId: 'territorios-mesa',
  storageBucket: 'territorios-mesa.firebasestorage.app',
  messagingSenderId: '286007185054',
  appId: '1:286007185054:web:40b5c5cfd41b1b3b55b58f',
};

export const app = initializeApp(firebaseConfig);

let firestoreDb;
try {
  firestoreDb = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentSingleTabManager({}) }),
  });
} catch {
  firestoreDb = getFirestore(app);
}

export const db = firestoreDb;

export { collection, doc, getDoc, onSnapshot, setDoc };

