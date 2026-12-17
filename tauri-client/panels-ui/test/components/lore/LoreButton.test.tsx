// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ ai: true, version: '0.9.1' as string | null }));
const bridge = vi.hoisted(() => ({ panelOpen: vi.fn(async () => {}) }));
vi.mock('../../../src/lib/tauriBridge.js', () => bridge);
vi.mock('../../../src/hooks/useVersionCheck.js', () => ({
  useVersionCheck: () => ({ serverVersion: env.version }),
}));
vi.mock('../../../src/hooks/useServerFeatures.js', () => ({
  useServerFeatures: () => ({ ai: env.ai }),
}));

import { LoreButton } from '../../../src/components/lore/LoreButton.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(env, { ai: true, version: '0.9.1' });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const draw = () =>
  act(async () =>
    root.render(
      <Theme>
        <LoreButton />
      </Theme>,
    ),
  );

describe('LoreButton', () => {
  it('opens Lore Import in its own window', async () => {
    await draw();
    await act(async () =>
      host.querySelector<HTMLButtonElement>('[aria-label="Lore Import"]')!.click(),
    );
    expect(bridge.panelOpen).toHaveBeenCalledWith('lore');
  });

  it('is not there without the AI, or on a server older than 0.9.1', async () => {
    env.ai = false;
    await draw();
    expect(host.querySelector('button')).toBeNull();
    Object.assign(env, { ai: true, version: '0.9.0' });
    await draw();
    expect(host.querySelector('button')).toBeNull();
  });
});
