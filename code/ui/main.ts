import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { setUpTabs } from './tabs';
import { setUpCreateTab } from './create-tab';
import { setUpPatternsTab } from './patterns-tab';

const tabs = setUpTabs();
const patternsTab = setUpPatternsTab();
// Saving a new pattern takes her straight to it in "My patterns".
setUpCreateTab((id) => {
  tabs.show('tab-patterns');
  patternsTab.open(id);
});

// --- Updates: a new version waits until she taps "Update". ---
const banner = document.querySelector<HTMLDivElement>('#update-banner')!;
const updateButton = document.querySelector<HTMLButtonElement>('#update-button')!;

const updateSW = registerSW({
  onNeedRefresh() {
    banner.hidden = false;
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

// Ask the browser not to evict her patterns when the device is low on space.
navigator.storage?.persist?.();
