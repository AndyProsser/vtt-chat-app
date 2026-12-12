import '@radix-ui/themes/styles.css';
import '@vtt-chat-app/ui-kit/fonts/core';
import '@vtt-chat-app/ui-kit/tokens.css';
import '@vtt-chat-app/ui-kit/guide.css';
import './styles/tokens.css';
import './styles/theme.css';
import './styles/main.css';
import '@vtt-chat-app/ui-kit/fonts/languages';

import { applyStoredReadingPrefs, followReadingPrefsFromOtherWindows } from '@vtt-chat-app/ui-kit';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { createRoot } from 'react-dom/client';

import { AppRoot } from './components/AppRoot.js';
import { trackWindowMinimized } from './lib/pageVisibility.js';
import { panelFromHash } from './lib/panelName.js';
import { applyStoredTheme, followThemeChangesFromOtherWindows } from './lib/themeStore.js';
import { windowReady } from './lib/tauriBridge.js';

const container = document.getElementById('root');
if (!container) throw new Error('panels-ui: #root element missing from index.html');

// Windows other than the main one fade in (main.css); the main window keeps its own screens' slide-down.
if (panelFromHash(window.location.hash) !== 'main')
  document.documentElement.classList.add('vtt-popout');

applyStoredTheme();
applyStoredReadingPrefs();
followReadingPrefsFromOtherWindows();
followThemeChangesFromOtherWindows();

// The page language follows the system, so the webview's spell checker picks the right dictionary (index.html says `en`).
if (navigator.language) document.documentElement.lang = navigator.language;

// A minimised window counts as hidden, so its timers stop even where the webview keeps saying it is visible.
void trackWindowMinimized(getCurrentWindow()).catch(() => undefined);

createRoot(container).render(<AppRoot />);

// Windows start hidden; show this one after the first frame has actually been painted.
requestAnimationFrame(() => {
  requestAnimationFrame(() => {
    void windowReady().catch((e: unknown) => console.error('[panels-ui] window_ready failed', e));
  });
});
