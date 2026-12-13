import {createRoot} from 'react-dom/client';
import {setWorkerUrl} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import App from './App.tsx';
import './index.css';

setWorkerUrl(maplibreWorkerUrl);

createRoot(document.getElementById('root')!).render(<App />);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const serviceWorkerUrl = `${import.meta.env.BASE_URL}sw.js?v=${__APP_VERSION__}`;
    navigator.serviceWorker
      .register(serviceWorkerUrl, {scope: import.meta.env.BASE_URL})
      .catch((error: unknown) => {
        console.error('Crosswalk service worker registration failed:', error);
      });
  });
}
