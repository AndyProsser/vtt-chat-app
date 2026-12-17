import '@radix-ui/themes/styles.css';
import '@vtt-chat-app/ui-kit/fonts/core';
import '@vtt-chat-app/ui-kit/tokens.css';
import './styles/palette.css';
import './styles/theme.css';
import './styles/markdown.css';
import './styles/phone.css';
import './styles/lore.css';
import '@vtt-chat-app/ui-kit/fonts/languages';

import { Theme } from '@radix-ui/themes';
import { applyStoredReadingPrefs, followReadingPrefsFromOtherWindows } from '@vtt-chat-app/ui-kit';
import { createRoot } from 'react-dom/client';

import { useSystemAppearance } from './hooks/useSystemAppearance.js';

import { PhoneApp } from './components/phone/PhoneApp.js';

const container = document.getElementById('root');
if (!container) throw new Error('web: #root element missing from app.html');

/** Radix needs to be told light or dark; this follows the operating system (CLAUDE.md §4). */
function Root() {
  const appearance = useSystemAppearance();
  return (
    <Theme appearance={appearance} accentColor="violet" radius="large">
      <PhoneApp />
    </Theme>
  );
}

// An old browser was shown a notice by /old-browser.js (before this ran): do not start the app behind it.
if (!(window as { __vttOldBrowser?: boolean }).__vttOldBrowser) {
  applyStoredReadingPrefs();
  followReadingPrefsFromOtherWindows();
  createRoot(container).render(<Root />);
}
