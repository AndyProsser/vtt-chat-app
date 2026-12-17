// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({
  status: { phase: 'idle', elapsedMs: 0, level: 0, error: null as string | null },
  calls: [] as string[],
  fail: null as string | null,
}));
vi.mock('../../../src/lib/tauriBridge.js', () => ({
  narrationStatus: vi.fn(async () => {
    env.calls.push('status');
    return { ...env.status };
  }),
  narrationStart: vi.fn(async () => {
    env.calls.push('start');
    env.status = { phase: 'recording', elapsedMs: 0, level: 0.5, error: null };
  }),
  narrationStop: vi.fn(async () => {
    env.calls.push('stop');
    env.status = { phase: 'ready', elapsedMs: 0, level: 0, error: null };
  }),
  narrationFinish: vi.fn(async (campaignId: string) => {
    env.calls.push(`finish ${campaignId}`);
    if (env.fail) throw env.fail;
    env.status = { phase: 'idle', elapsedMs: 0, level: 0, error: null };
  }),
  narrationDiscard: vi.fn(async () => {
    env.calls.push('discard');
    env.status = { phase: 'idle', elapsedMs: 0, level: 0, error: null };
  }),
  accountErrorMessage: (e: unknown) => String(e),
}));
vi.mock('../../../src/hooks/useAccount.js', () => ({
  useAccount: () => ({ status: { campaignId: 't1' } }),
}));

import { Narrate } from '../../../src/components/lore/Narrate.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>;
let host: HTMLElement;
let added: number;
beforeEach(async () => {
  vi.useFakeTimers();
  env.status = { phase: 'idle', elapsedMs: 0, level: 0, error: null };
  env.calls = [];
  env.fail = null;
  added = 0;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <Theme>
        <Narrate maxFileBytes={1000} onAdded={() => void added++} />
      </Theme>,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});
const button = (name: string) =>
  [...host.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name,
  );
const click = (name: string) => act(async () => button(name)!.click());
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe('Narrate', () => {
  it('asks once on opening and then leaves the app alone', async () => {
    await wait(10_000);
    expect(env.calls).toEqual(['status']);
  });

  it('shows the time and level while recording, then offers Add or Discard', async () => {
    await click('Record');
    env.status = { phase: 'recording', elapsedMs: 65_000, level: 0.5, error: null };
    await wait(300);
    expect(host.textContent).toContain('1:05');
    expect(host.querySelector('meter, [role="meter"]')).not.toBeNull();
    await click('Stop');
    expect(button('Add')).toBeDefined();
    expect(button('Discard')).toBeDefined();
  });

  it('adds the recording to the campaign it was made for', async () => {
    await click('Record');
    await click('Stop');
    await click('Add');
    expect(env.calls).toContain('finish t1');
    expect(added).toBe(1);
    expect(button('Record')).toBeDefined();
  });

  it('keeps the recording when the upload fails, and offers to try again', async () => {
    await click('Record');
    await click('Stop');
    env.fail = 'the server is away';
    await click('Add');
    expect(host.textContent).toContain('the server is away');
    expect(button('Try again')).toBeDefined();
    expect(env.calls).not.toContain('discard');
  });

  it('discards', async () => {
    await click('Record');
    await click('Stop');
    await click('Discard');
    expect(env.calls).toContain('discard');
    expect(button('Record')).toBeDefined();
  });

  it('lets go of the microphone and stops asking when the panel closes', async () => {
    await click('Record');
    act(() => root.unmount());
    expect(env.calls).toContain('stop');
    const asked = env.calls.length;
    await wait(5_000);
    expect(env.calls).toHaveLength(asked);
    root = createRoot(host);
  });
});
