import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';

if (import.meta.env.DEV && 'serviceWorker' in navigator) {
  // La app original usa una caché cache-first para CSS/JS de producción. En Vite
  // puede devolver estilos viejos del admin durante el desarrollo; limpiar solo
  // las cachés estáticas de esta app y no registrar el worker en localhost.
  window.addEventListener('load', () => {
    const hadController = Boolean(navigator.serviceWorker.controller);
    const reloadKey = 'territorios.dev.sw-cleaned';
    void Promise.all([
      navigator.serviceWorker.getRegistrations().then(registrations =>
        Promise.all(registrations.map(registration => registration.unregister())),
      ),
      caches.keys().then(keys =>
        Promise.all(keys.filter(key => key.startsWith('la-mesa-')).map(key => caches.delete(key))),
      ),
    ]).then(() => {
      if (hadController && sessionStorage.getItem(reloadKey) !== '1') {
        sessionStorage.setItem(reloadKey, '1');
        window.location.reload();
      }
    });
  });
} else if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
