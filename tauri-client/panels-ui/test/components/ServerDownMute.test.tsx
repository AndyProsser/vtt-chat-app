// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/lib/tauriBridge.js', () => ({
  onOfferConnect: vi.fn(async () => () => undefined),
  setMicrophoneMuted: vi.fn(async () => undefined),
}));
vi.mock('../../src/components/ConnectPrompt.js', () => ({ ConnectPrompt: () => null }));

import { MuteIcon } from '../../src/components/MuteIcon.js';
import { useMicrophoneStore } from '../../src/lib/microphoneStore.js';
import { useServerStore } from '../../src/lib/serverStore.js';
import { useLiveKitStore } from '../../src/lib/store.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  useLiveKitStore.setState({ connected: true });
  useMicrophoneStore.setState({ muted: true });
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
        <MuteIcon />
      </Theme>,
    );
  });
  return host.querySelector<HTMLButtonElement>('button')!;
};

describe('the mute button when the server is down', () => {
  it('is turned off while the mic is closed (it would open it), and says why', async () => {
    const button = await render(true);
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-label')).toContain('server');
  });

  it('can still mute a live microphone, so one that is open can always be closed', async () => {
    useLiveKitStore.setState({ connected: true });
    useMicrophoneStore.setState({ muted: false });
    const button = await render(true);
    expect(button.disabled).toBe(false);
  });

  it('works while the server is up', async () => {
    const button = await render(false);
    expect(button.disabled).toBe(false);
  });
});
