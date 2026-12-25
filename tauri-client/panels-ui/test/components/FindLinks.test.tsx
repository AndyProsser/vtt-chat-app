// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import type { LoreLinkRun } from '@vtt-chat-app/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({
  version: '0.9.6',
  run: null as unknown,
  started: null as unknown,
  refusal: null as string | null,
  posts: 0,
  down: false,
  gets: 0,
}));
vi.mock('../../src/lib/tauriBridge.js', () => ({
  campaignApi: vi.fn(async (method: string) => {
    if (method === 'GET') {
      env.gets += 1;
      // A broken server, but not for ever, so a tight retry loop fails the test instead of hanging it.
      if (env.down && env.gets < 50) throw new Error('server unreachable');
      return { run: env.run };
    }
    env.posts += 1;
    if (env.refusal) throw new Error(env.refusal);
    env.run = env.started;
    return { run: env.started };
  }),
  accountErrorMessage: (e: unknown) => (e as Error).message,
}));
vi.mock('../../src/hooks/useAccount.js', () => ({
  useAccount: () => ({ status: { campaignId: 't1' } }),
}));
vi.mock('../../src/hooks/useVersionCheck.js', () => ({
  useVersionCheck: () => ({ serverVersion: env.version }),
}));

import { FindLinks } from '../../src/components/lore/FindLinks.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
const run = (status: LoreLinkRun['status'], over: Partial<LoreLinkRun> = {}): LoreLinkRun => ({
  status,
  done: 0,
  total: 0,
  added: 0,
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(env, {
    version: '0.9.6',
    run: null,
    started: run('queued'),
    refusal: null,
    posts: 0,
    down: false,
    gets: 0,
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});
const draw = () =>
  act(async () => {
    root.render(
      <Theme>
        <FindLinks />
      </Theme>,
    );
  });
const button = () => host.querySelector('button')!;
const later = () => act(async () => void (await vi.advanceTimersByTimeAsync(3000)));

describe('Find links', () => {
  it('is hidden on a server older than 0.9.6', async () => {
    env.version = '0.9.5';
    await draw();
    expect(host.querySelector('button')).toBeNull();
  });

  it('starts a run, shows how far it is, and stops asking once done', async () => {
    await draw();
    expect(button().textContent).toBe('Find links');
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => button().click());
    expect(env.posts).toBe(1);
    expect(host.textContent).toContain('Looking…');
    expect(button().disabled).toBe(true);
    env.run = run('running', { done: 3, total: 12 });
    await later();
    expect(host.textContent).toContain('Looking… 3 of 12');
    env.run = run('done', { done: 12, total: 12, added: 14 });
    await later();
    expect(host.textContent).toContain('Added 14 links');
    expect(button().disabled).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    [run('done', { added: 1 }), 'Added 1 link'],
    [run('done'), 'No new links'],
    [run('failed'), 'Could not finish. Try again.'],
  ])('says how the last run ended: %o', async (last, words) => {
    env.run = last;
    await draw();
    expect(host.textContent).toContain(words);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('shows why the server refused', async () => {
    env.refusal = 'a transmutation is running';
    await draw();
    await act(async () => button().click());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('a transmutation is running');
  });

  it('waits before asking a server that is down again, and picks the run up when it is back', async () => {
    env.run = run('running', { total: 2 });
    await draw();
    env.down = true;
    env.gets = 0;
    await later();
    await later();
    expect(env.gets).toBe(2);
    env.down = false;
    env.run = run('done', { done: 2, total: 2, added: 1 });
    await later();
    expect(host.textContent).toContain('Added 1 link');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('asks nothing more once the panel is closed', async () => {
    env.run = run('running', { total: 2 });
    await draw();
    expect(vi.getTimerCount()).toBe(1);
    act(() => root.render(null));
    expect(vi.getTimerCount()).toBe(0);
  });
});
