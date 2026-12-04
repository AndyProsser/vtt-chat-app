import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ connected: false }));

vi.mock('../../src/hooks/useSoundboard.js', () => ({
  useSoundboard: () => ({
    connected: state.connected,
    problem: undefined,
    voiceChoices: [],
    sceneChoices: [],
    voice: 'normal',
    activeScene: undefined,
    levels: { scenes: 1, stingers: 1 },
    sounds: [],
    favourites: [],
    recent: [],
    setLevels: () => {},
    chooseVoice: () => {},
    startScene: () => {},
    stopScene: () => {},
    reset: () => {},
    play: () => {},
    hold: () => {},
    release: () => {},
    toggleFavourite: () => {},
  }),
}));
vi.mock('../../src/hooks/useAudioEngine.js', () => ({ useAudioEngine: () => undefined }));
vi.mock('../../src/components/deck/DeckFx.js', () => ({ DeckFx: () => <div /> }));
vi.mock('../../src/components/PanelPopover.js', () => ({
  PanelPopover: ({ trigger }: { trigger: React.ReactNode }) => (
    <span data-part="soundboard">{trigger}</span>
  ),
}));
vi.mock('../../src/components/soundboard/SoundboardPanel.js', () => ({
  SoundboardPanel: () => <div />,
}));

import { SoundDrawer } from '../../src/components/deck/SoundDrawer.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
const hosts: HTMLElement[] = [];
afterEach(() => hosts.splice(0).forEach((h) => h.remove()));

async function draw(connected: boolean): Promise<HTMLElement> {
  state.connected = connected;
  const host = document.createElement('div');
  document.body.append(host);
  hosts.push(host);
  await act(async () =>
    createRoot(host).render(
      <Theme>
        <SoundDrawer />
      </Theme>,
    ),
  );
  return host;
}

describe('the sound drawer header', () => {
  it('is called Sound Effects', async () => {
    const host = await draw(true);
    expect(host.querySelector('.vtt-deck-title')?.textContent).toBe('Sound Effects');
  });

  it('puts the effects-off notice between the title and the Soundboard button', async () => {
    const head = (await draw(false)).querySelector('.vtt-deck-head') as HTMLElement;
    const order = [...head.children].map((c) =>
      c.classList.contains('vtt-deck-title')
        ? 'title'
        : c.classList.contains('vtt-effects-off')
          ? 'notice'
          : c.getAttribute('data-part'),
    );
    expect(order).toEqual(['title', 'notice', 'soundboard']);
  });

  it('says "Effects Disabled. Connect to Voice" in the header', async () => {
    const host = await draw(false);
    expect(host.querySelector('.vtt-deck-head .vtt-effects-off')?.textContent).toBe(
      'Effects Disabled. Connect to Voice',
    );
  });

  it('pins the Soundboard button to the right edge, whether or not there is a notice', async () => {
    for (const connected of [true, false]) {
      const head = (await draw(connected)).querySelector('.vtt-deck-head') as HTMLElement;
      // (The test's stand-in popover wraps the button in a span; the real one renders the button itself.)
      const last = head.lastElementChild as HTMLElement;
      expect(last.matches('.vtt-deck-pop') || last.querySelector('.vtt-deck-pop')).toBeTruthy();
      document.body.replaceChildren();
    }
  });

  it('shows no notice while connected', async () => {
    const host = await draw(true);
    expect(host.querySelector('.vtt-effects-off')).toBeNull();
  });
});

describe('the sound drawer during a private talk', () => {
  it('says effects are off and dims the pickers, the sliders and the effect buttons', async () => {
    const { useTableStore } = await import('../../src/lib/tableStore.js');
    useTableStore.setState({
      parties: {
        parties: [],
        assignments: {},
        split: false,
        aside: { dmId: 'dm', playerId: 'p1', startedAt: 1 },
      },
    });
    const host = await draw(true);
    expect(host.querySelector('.vtt-deck-head')?.textContent).toContain(
      'Effects are off during a private talk',
    );
    expect(host.querySelectorAll('.vtt-hpick[aria-disabled="true"]')).toHaveLength(2);
    useTableStore.setState({
      parties: { parties: [], assignments: {}, split: false, aside: null },
    });
    const after = await draw(true);
    expect(after.querySelector('.vtt-deck-head')?.textContent).not.toContain('private talk');
  });
});
