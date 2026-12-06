import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { stitchAspect } from '../backend/pattern';

const statusList = document.querySelector<HTMLUListElement>('#status')!;

function report(label: string, value: string) {
  const li = document.createElement('li');
  li.innerHTML = `<strong>${label}</strong> ${value}`;
  statusList.append(li);
}

// --- Updates: a new version waits until she taps "Update". ---
const banner = document.querySelector<HTMLDivElement>('#update-banner')!;
const updateButton = document.querySelector<HTMLButtonElement>('#update-button')!;

const updateSW = registerSW({
  onNeedRefresh() {
    banner.hidden = false;
  },
  onOfflineReady() {
    report('Offline:', 'ready, works without internet');
  },
  onRegisteredSW(_url, registration) {
    if (!registration) return;
    // iOS keeps home-screen apps suspended, so also check for updates when it comes back to the foreground.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) registration.update();
    });
  },
});

updateButton.addEventListener('click', () => updateSW(true));

// --- Startup checks ---
async function checkEnvironment() {
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  report('Installed:', standalone ? 'yes (home screen)' : 'no (browser tab)');

  if (navigator.storage?.persist) {
    const persisted = await navigator.storage.persist();
    report('Persistent storage:', persisted ? 'granted' : 'not granted');
  }

  if (navigator.gpu) {
    const adapter = await navigator.gpu.requestAdapter();
    report('WebGPU:', adapter ? 'available' : 'API present, no adapter');
  } else {
    const gl = document.createElement('canvas').getContext('webgl2');
    report('WebGPU:', gl ? 'not available (WebGL2 fallback OK)' : 'not available, no WebGL2');
  }

  // Sanity check that the UI can call into the backend.
  const aspect = stitchAspect({ stitchesPer4in: 20, rowsPer4in: 28 });
  report('Backend:', `OK (stitch aspect at 20 x 28 gauge = ${aspect.toFixed(2)})`);
}

checkEnvironment();
