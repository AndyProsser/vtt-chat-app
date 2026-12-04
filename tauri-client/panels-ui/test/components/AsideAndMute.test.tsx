// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({
  unmuted: 0,
  ended: [] as unknown[],
  voice: [] as string[],
}));
vi.mock('../../src/lib/tauriBridge.js', () => ({
  setMicrophoneMuted: vi.fn(async (m: boolean) => {
    if (!m) bridge.unmuted += 1;
  }),
  syncCommand: vi.fn(async (_t: string, d: unknown) => {
    bridge.ended.push(d);
  }),
  voiceEffectSet: vi.fn(async (v: string) => {
    bridge.voice.push(v);
  }),
}));

import { AsideBanner } from '../../src/components/AsideBanner.js';
import { AsideEffectsOff } from '../../src/components/AsideEffectsOff.js';
import { MuteAskNotice } from '../../src/components/MuteAskNotice.js';
import { MuteRequestNotice } from '../../src/components/MuteRequestNotice.js';
import { useMicrophoneStore } from '../../src/lib/microphoneStore.js';
import { useMuteAskStore } from '../../src/lib/muteAskStore.js';
import { useTableStore } from '../../src/lib/tableStore.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
const members = [
  { userId: 'dm', role: 'dm', displayName: 'Dee', inVoice: true, muted: false },
  { userId: 'p1', role: 'player', displayName: 'Pat', inVoice: true, muted: false },
  { userId: 'p2', role: 'player', displayName: 'Sam', inVoice: true, muted: false },
] as never[];

beforeEach(() => {
  bridge.unmuted = 0;
  bridge.ended = [];
  bridge.voice = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  useTableStore.setState({ members });
  useMuteAskStore.getState().clear();
  useMicrophoneStore.getState().applyMic({ muted: true });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const render = async (node: React.ReactNode) => {
  await act(async () => {
    root.render(<Theme>{node}</Theme>);
  });
};
const talk = (startedAt: number | null = Date.now() - 130_000) =>
  useTableStore.setState({
    parties: {
      parties: [],
      assignments: {},
      split: false,
      aside: { dmId: 'dm', playerId: 'p1', startedAt },
    },
  });

describe('the aside banner', () => {
  it('shows the clock to everyone, and an End button only to the two in the talk', async () => {
    talk();
    for (const [who, canEnd] of [
      ['dm', true],
      ['p1', true],
      ['p2', false],
    ] as const) {
      await render(<AsideBanner selfId={who} />);
      expect(host.querySelector('.vtt-aside-clock')?.textContent).toMatch(/^2:1\d$/);
      expect(!!host.querySelector('button')).toBe(canEnd);
    }
  });
  it('ends the talk from the player’s own button', async () => {
    talk();
    await render(<AsideBanner selfId="p1" />);
    await act(async () => {
      host.querySelector('button')!.click();
    });
    expect(bridge.ended).toEqual([{ userId: null }]);
  });
});

describe('the DM’s voice when a talk starts', () => {
  it('goes back to normal once, for the DM in the talk only', async () => {
    useTableStore.setState({
      parties: { parties: [], assignments: {}, split: false, aside: null },
    });
    await render(<AsideEffectsOff selfId="dm" />);
    expect(bridge.voice).toEqual([]);
    talk();
    await render(<AsideEffectsOff selfId="dm" />);
    expect(bridge.voice).toEqual(['normal']);
    await render(<AsideEffectsOff selfId="dm" />);
    expect(bridge.voice).toEqual(['normal']);
  });
  it('leaves a bystander’s settings alone', async () => {
    talk();
    await render(<AsideEffectsOff selfId="p2" />);
    expect(bridge.voice).toEqual([]);
  });
});

describe('the player’s mute-request notice', () => {
  it('names the DM and unmutes with one click, only while muted because they asked', async () => {
    await render(<MuteRequestNotice />);
    expect(host.textContent).toBe('');
    useMicrophoneStore.getState().applyMic({ muted: true, requested: true });
    await render(<MuteRequestNotice />);
    expect(host.textContent).toContain('Dee (the DM) asked you to mute');
    await act(async () => {
      host.querySelector('button')!.click();
    });
    expect(bridge.unmuted).toBe(1);
    useMicrophoneStore.getState().applyMic({ muted: false, requested: false });
    await render(<MuteRequestNotice />);
    expect(host.textContent).toBe('');
  });
});

describe('the DM’s did-it-land notice', () => {
  it('waits, then confirms when the player’s state flips to muted', async () => {
    useMuteAskStore.getState().start('p1', 'Pat', Date.now());
    await render(<MuteAskNotice />);
    expect(host.textContent).toBe('Asked Pat to mute…');
    useTableStore.setState({
      members: members.map((m) =>
        (m as { userId: string }).userId === 'p1' ? { ...(m as object), muted: true } : m,
      ) as never[],
    });
    await render(<MuteAskNotice />);
    expect(host.textContent).toBe('Pat is muted');
  });
  it('says the app did not confirm after five seconds of silence', async () => {
    useMuteAskStore.getState().start('p1', 'Pat', Date.now() - 6000);
    await render(<MuteAskNotice />);
    expect(host.textContent).toBe("Pat's app did not confirm");
  });
});
