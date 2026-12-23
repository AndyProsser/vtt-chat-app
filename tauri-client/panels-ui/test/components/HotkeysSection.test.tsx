// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { KeysView } from '../../src/lib/keysBridge.js';

const bridge = vi.hoisted(() => ({
  keysGet: vi.fn(),
  keysSet: vi.fn(),
  keysReset: vi.fn(),
  keysOpenSettings: vi.fn(async () => undefined),
  onKeysChanged: vi.fn(async () => () => undefined),
}));
vi.mock('../../src/lib/keysBridge.js', () => bridge);

import { HotkeysSection } from '../../src/components/settings/HotkeysSection.js';

const view = (over: Partial<KeysView> = {}): KeysView => ({
  source: 'app',
  unavailable: null,
  canOpenSettings: false,
  actions: [
    { id: 'push-to-talk', label: 'Push to talk (hold)', key: 'Ctrl+Alt+V', problem: null },
    { id: 'toggle-mute', label: 'Mute or unmute', key: 'Ctrl+Shift+M', problem: null },
    { id: 'toggle-panel', label: 'Show or hide the window', key: null, problem: null },
    { id: 'end-aside', label: 'End an aside', key: 'Ctrl+Shift+E', problem: null },
    { id: 'open-recall', label: 'Open Recall', key: 'Ctrl+Shift+R', problem: null },
  ],
  ...over,
});

let root: Root;
let host: HTMLElement;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  bridge.keysGet.mockResolvedValue(view());
  bridge.keysSet.mockReset().mockResolvedValue(view());
  bridge.keysReset.mockReset().mockResolvedValue(view());
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const draw = () =>
  act(async () =>
    root.render(
      <Theme>
        <HotkeysSection />
      </Theme>,
    ),
  );
const button = (name: string) =>
  [...host.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  );
const click = (name: string) => act(async () => button(name)!.click());
const key = (init: KeyboardEventInit) =>
  act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', init)));

describe('HotkeysSection', () => {
  it('sends the combination pressed after Change', async () => {
    await draw();
    await click('Change Push to talk (hold)');
    await key({ code: 'ControlLeft', ctrlKey: true });
    expect(bridge.keysSet).not.toHaveBeenCalled();
    await key({ code: 'KeyB', ctrlKey: true, altKey: true });
    expect(bridge.keysSet).toHaveBeenCalledWith('push-to-talk', 'Ctrl+Alt+B');
  });

  it('Escape gives up without changing anything', async () => {
    await draw();
    await click('Change Mute or unmute');
    await key({ code: 'Escape' });
    await key({ code: 'KeyB', ctrlKey: true });
    expect(bridge.keysSet).not.toHaveBeenCalled();
  });

  it('shows why a key was refused and keeps the old one', async () => {
    bridge.keysSet.mockRejectedValue('Already used by "Open Recall".');
    await draw();
    await click('Change Mute or unmute');
    await key({ code: 'KeyR', ctrlKey: true, shiftKey: true });
    expect(host.textContent).toContain('Already used by "Open Recall".');
    expect(host.textContent).toContain('Ctrl+Shift+M');
  });

  it('clears one key and resets all', async () => {
    await draw();
    await click('Clear Mute or unmute');
    expect(bridge.keysSet).toHaveBeenCalledWith('toggle-mute', null);
    await click('Reset to defaults');
    expect(bridge.keysReset).toHaveBeenCalled();
  });

  it('only shows the keys when the desktop holds them', async () => {
    bridge.keysGet.mockResolvedValue(view({ source: 'desktop' }));
    await draw();
    expect(host.querySelectorAll('button')).toHaveLength(0);
    expect(host.textContent).toContain('desktop’s settings');
    expect(host.textContent).toContain('another program');
    expect(host.textContent).toContain('Ctrl+Alt+V');
  });

  it('opens the desktop’s page for the keys where it can', async () => {
    bridge.keysGet.mockResolvedValue(view({ source: 'desktop', canOpenSettings: true }));
    await draw();
    await click('Open settings');
    expect(bridge.keysOpenSettings).toHaveBeenCalled();
  });

  it('spins for a few seconds after opening, since the page is slow to appear', async () => {
    bridge.keysGet.mockResolvedValue(view({ source: 'desktop', canOpenSettings: true }));
    await draw();
    vi.useFakeTimers();
    try {
      await click('Open settings');
      expect(button('Open settings')!.disabled).toBe(true);
      expect(host.querySelector('.rt-Spinner')).not.toBeNull();
      await act(async () => void vi.advanceTimersByTime(5000));
      expect(button('Open settings')!.disabled).toBe(false);
      expect(host.querySelector('.rt-Spinner')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('says why there are no global keys', async () => {
    bridge.keysGet.mockResolvedValue(
      view({ source: 'desktop', unavailable: 'Global keys are off: the dialog was closed.' }),
    );
    await draw();
    expect(host.textContent).toContain('Global keys are off');
  });
});
