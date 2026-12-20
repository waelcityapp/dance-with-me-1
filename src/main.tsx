import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import Club from './Club';
import './index.css';


// Register Service Worker for PWA and Web Push
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((registration) => {
        console.log('[CityEve SW] Service Worker registered with scope:', registration.scope);
      })
      .catch((error) => {
        console.warn('[CityEve SW] Service Worker registration failed:', error);
      });
  });
}

async function start() {
  const isClub = /^\/(?:club|elite(?:\.html)?)\/?$/.test(location.pathname);
  const Page = isClub ? Club : (await import('./App.tsx')).default;
  if (!isClub) await import('./lib/accountReferenceBootstrap');
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Page />
    </StrictMode>,
  );
}
void start();
