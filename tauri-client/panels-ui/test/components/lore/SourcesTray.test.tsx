// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import type { LoreOverview, LoreSource } from '@vtt-chat-app/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => [] as { call: string; body: unknown }[]);
const env = vi.hoisted(() => ({
  ai: true,
  version: '0.9.1' as string | null,
  overview: null as unknown,
}));
vi.mock('../../../src/lib/tauriBridge.js', () => ({
  campaignApi: vi.fn(async (method: string, path: string, body?: unknown) => {
    if (method === 'GET') return env.overview;
    api.push({ call: `${method} ${path}`, body });
    return {};
  }),
  loreUpload: vi.fn(),
  narrationStatus: vi.fn(async () => ({ phase: 'idle', elapsedMs: 0, level: 0, error: null })),
  onSyncEvent: vi.fn(async () => () => undefined),
  accountErrorMessage: (e: unknown) => String(e),
}));
vi.mock('../../../src/hooks/useAccount.js', () => ({
  useAccount: () => ({ status: { campaignId: 't1', userId: 'dm' } }),
}));
vi.mock('../../../src/hooks/useVersionCheck.js', () => ({
  useVersionCheck: () => ({ serverVersion: env.version, features: { ai: env.ai } }),
}));
vi.mock('../../../src/hooks/useServerFeatures.js', () => ({
  useServerFeatures: () => ({ ai: env.ai }),
}));

import { SourcesTray } from '../../../src/components/lore/SourcesTray.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
const source = (over: Partial<LoreSource> = {}): LoreSource => ({
  id: 's1',
  title: 'Harbour notes',
  kind: 'paste',
  status: 'ready',
  built: false,
  createdAt: 1,
  updatedAt: 1,
  ...over,
});
const overview = (over: Partial<LoreOverview> = {}): LoreOverview => ({
  sources: [source()],
  build: null,
  waiting: 0,
  ...over,
});
beforeEach(() => {
  api.length = 0;
  Object.assign(env, { ai: true, version: '0.9.1', overview: overview() });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const draw = () =>
  act(async () => {
    root.render(
      <Theme>
        <SourcesTray />
      </Theme>,
    );
  });
const button = (name: string) =>
  [...host.querySelectorAll('button')].find(
    (b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
  );
const click = (name: string) => act(async () => button(name)!.click());
const set = (selector: string, value: string) =>
  act(async () => {
    const el = host.querySelector(selector) as HTMLInputElement | HTMLTextAreaElement;
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

describe('the Lore Import sources tray', () => {
  it('is absent on a server without AI', async () => {
    env.ai = false;
    await draw();
    expect(host.querySelector('.vtt-lore')).toBeNull();
  });
  it.each(['0.9.0', null])('is absent when the server says %s', async (version) => {
    env.version = version;
    await draw();
    expect(host.querySelector('.vtt-lore')).toBeNull();
  });
  it.each(['0.9.1-dev.1', '0.9.1', '0.9.4'])('is there for a %s server', async (version) => {
    env.version = version;
    await draw();
    expect(host.querySelector('.vtt-lore')).not.toBeNull();
  });

  it.each([
    ['ready', 'Ready'],
    ['reading', 'Reading…'],
    ['no-text', 'No text found'],
    ['failed', 'Could not be read'],
  ] as const)('shows a %s source as %s', async (status, label) => {
    env.overview = overview({ sources: [source({ status })] });
    await draw();
    const row = host.querySelector('.vtt-lore-row')!;
    expect(row.textContent).toContain('Harbour notes');
    expect(
      row.textContent?.includes(label) || row.querySelector(`[aria-label="${label}"]`) !== null,
    ).toBe(true);
  });

  it('offers Build for a source no build has read', async () => {
    await draw();
    expect(button('Build')?.disabled).toBe(false);
    await click('Build');
    expect(api).toEqual([{ call: 'POST lore/build', body: undefined }]);
  });
  it('disables Build when everything is read and nothing waits', async () => {
    env.overview = overview({ sources: [source({ built: true })] });
    await draw();
    expect(button('Build')?.disabled).toBe(true);
  });
  it('offers Build again while a suggestion waits', async () => {
    env.overview = overview({ sources: [source({ built: true })], waiting: 1 });
    await draw();
    expect(button('Build')?.disabled).toBe(false);
  });
  it('shows progress and no Build button while a build runs', async () => {
    env.overview = overview({ build: { id: 'b', status: 'running', done: 3, total: 8 } });
    await draw();
    expect(host.textContent).toContain('Reading 3 of 8');
    expect(button('Build')).toBeUndefined();
  });
  it('says a queued build is waiting its turn', async () => {
    env.overview = overview({ build: { id: 'b', status: 'queued', done: 0, total: 0 } });
    await draw();
    expect(host.textContent).toContain('Waiting to start');
    expect(button('Build')).toBeUndefined();
  });
  it('says when the last build failed, and lets it be tried again', async () => {
    env.overview = overview({ build: { id: 'b', status: 'failed', done: 1, total: 8 } });
    await draw();
    expect(host.textContent).toContain('The last build did not finish');
    expect(button('Build')?.disabled).toBe(false);
  });

  it('posts a paste as title and text', async () => {
    await draw();
    await click('Paste text');
    await set('input[aria-label="Title"]', 'Session zero');
    await set('textarea[aria-label="Text"]', 'The harbour is cursed.');
    await click('Add');
    expect(api).toEqual([
      {
        call: 'POST lore/sources',
        body: { title: 'Session zero', text: 'The harbour is cursed.' },
      },
    ]);
  });

  it('asks once before deleting a source', async () => {
    await draw();
    await click('Remove Harbour notes');
    expect(api).toEqual([]);
    await click('Remove?');
    expect(api).toEqual([{ call: 'DELETE lore/sources/s1', body: undefined }]);
  });
});
