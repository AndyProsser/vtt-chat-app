// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ phase: 'idle' as string, calls: [] as string[] }));

function reply(command: string): unknown {
  state.calls.push(command);
  switch (command) {
    case 'audio_devices':
      return { inputs: [], outputs: [], chosenInput: null, chosenOutput: null };
    case 'audio_engine':
      return {
        engine: 'mixer',
        active: null,
        micGain: 1,
        autoGain: true,
        headphones: false,
        noiseFilter: 'standard',
        voicePreset: 'natural',
        volumes: {},
      };
    case 'voice_catalog':
      return {
        characters: [{ name: 'normal', label: 'Normal', icon: 'user', tip: '', effect: false }],
        tones: [{ name: 'natural', label: 'Natural', hint: 'A good start.' }],
        defaultTone: 'natural',
      };
    case 'voice_test_status':
      return {
        phase: state.phase,
        elapsedMs: 0,
        totalMs: 5000,
        level: 0,
        error: null,
        hasClip: false,
      };
    case 'voice_test_record':
      state.phase = 'recording';
      return null;
    case 'voice_test_stop':
      state.phase = 'idle';
      return null;
    default:
      return null;
  }
}

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (command: string) => reply(command)),
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => undefined) }));

import { AudioSection } from '../../../src/components/settings/AudioSection.js';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  state.phase = 'idle';
  state.calls = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
const toggle = () =>
  host.querySelector('button[aria-controls="vtt-voice-test"]') as HTMLButtonElement;
const recordButton = () =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === 'Record 5 s');

describe('Settings → Audio: the voice test behind an icon', () => {
  it('starts hidden, and the icon before Voice tone shows and hides it', async () => {
    await act(async () =>
      root.render(
        <Theme>
          <AudioSection />
        </Theme>,
      ),
    );
    await settle();
    expect(recordButton()).toBeUndefined();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');

    await act(async () => toggle().click());
    await settle();
    expect(recordButton()).toBeDefined();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');

    await act(async () => toggle().click());
    expect(recordButton()).toBeUndefined();
  });

  it('stops a recording that is running when the test is hidden', async () => {
    await act(async () =>
      root.render(
        <Theme>
          <AudioSection />
        </Theme>,
      ),
    );
    await settle();
    await act(async () => toggle().click());
    await settle();
    await act(async () => recordButton()!.click());
    await settle();
    expect(state.phase).toBe('recording');

    await act(async () => toggle().click());
    await settle();
    expect(state.calls).toContain('voice_test_stop');
    expect(state.phase).toBe('idle');
  });
});

describe('Settings → Audio: headphones', () => {
  it('starts off and saves the choice when switched on', async () => {
    await act(async () =>
      root.render(
        <Theme>
          <AudioSection />
        </Theme>,
      ),
    );
    await settle();
    const phones = host.querySelector('[aria-label="I use headphones"]') as HTMLButtonElement;
    expect(phones.getAttribute('aria-checked')).toBe('false');
    await act(async () => phones.click());
    await settle();
    expect(state.calls).toContain('headphones_set');
    expect(phones.getAttribute('aria-checked')).toBe('true');
  });
});
