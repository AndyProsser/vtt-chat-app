// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The screens the buttons open are not what is tested here: only whether the buttons answer.
vi.mock('../../src/components/campaign/CampaignPanel.js', () => ({ CampaignPanel: () => null }));
vi.mock('../../src/components/HandoutsPanel.js', () => ({ HandoutsPanel: () => null }));
vi.mock('../../src/components/HistoryPanel.js', () => ({ HistoryPanel: () => null }));
vi.mock('../../src/components/LootPanel.js', () => ({ LootPanel: () => null }));
vi.mock('../../src/components/CampaignSwitcher.js', () => ({ CampaignSwitcher: () => null }));
vi.mock('../../src/components/RecordingIndicator.js', () => ({ RecordingIndicator: () => null }));
vi.mock('../../src/components/ServerFeature.js', () => ({
  ServerFeature: ({ children }: { children: unknown }) => children,
}));
vi.mock('../../src/components/SettingsWindow.js', () => ({ SettingsContent: () => null }));
vi.mock('../../src/hooks/useSoundActivity.js', () => ({ useSoundActivity: () => ({ total: 0 }) }));
vi.mock('../../src/hooks/useUnconfirmed.js', () => ({ useUnconfirmed: () => 0 }));
vi.mock('../../src/hooks/useUnreadHandouts.js', () => ({ useUnreadHandouts: () => 0 }));
vi.mock('../../src/hooks/useUnreadSessions.js', () => ({ useUnreadSessions: () => 0 }));

import { ServerDownBanner } from '../../src/components/ServerDownBanner.js';
import { TopBar } from '../../src/components/TopBar.js';
import { useServerStore } from '../../src/lib/serverStore.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  useServerStore.setState({ down: false });
});

const render = async (down: boolean) => {
  useServerStore.setState({ down });
  await act(async () => {
    root.render(
      <Theme>
        <TopBar dm effectsOpen={false} onToggleEffects={() => undefined} />
        <ServerDownBanner />
      </Theme>,
    );
  });
};
const button = (label: string) => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;

describe('the top bar when the server is down', () => {
  it('turns off every table button and leaves Settings working', async () => {
    await render(true);
    for (const label of [
      'Sound effects and voices',
      'Handouts',
      'Party inventory',
      'Session history',
      'Campaign',
      'Memory map',
    ]) {
      expect(button(label).disabled, label).toBe(true);
    }
    expect(button('Settings').disabled).toBe(false);
  });

  it('keeps every button working while the server is up', async () => {
    await render(false);
    for (const label of ['Sound effects and voices', 'Handouts', 'Settings']) {
      expect(button(label).disabled, label).toBe(false);
    }
  });
});

describe('the Memory map button', () => {
  it('sits right after Campaign, for the DM only', async () => {
    await render(false);
    const labels = () =>
      [...host.querySelectorAll('header button')].map((b) => b.getAttribute('aria-label'));
    expect(labels()[labels().indexOf('Campaign') + 1]).toBe('Memory map');
    await act(async () => {
      root.render(
        <Theme>
          <TopBar dm={false} effectsOpen={false} onToggleEffects={() => undefined} />
        </Theme>,
      );
    });
    expect(labels()).not.toContain('Memory map');
  });
});

describe('the server-down banner', () => {
  it('has an icon, with what happened on one line and what to expect on the next', async () => {
    await render(true);
    const banner = host.querySelector('.vtt-server-down')!;
    expect(banner.querySelector('svg')).not.toBeNull();
    expect(banner.querySelector('.vtt-server-down-title')?.textContent).toContain(
      'reach the server',
    );
    expect(banner.querySelector('.vtt-server-down-detail')?.textContent).toContain('Reconnecting');
  });
});
