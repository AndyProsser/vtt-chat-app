// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sent = vi.hoisted(() => [] as unknown[][]);
const api = vi.hoisted(() => [] as { call: string; body: unknown }[]);
const shelf = vi.hoisted(() => ({
  loot: [
    { id: 's1', name: 'Ember Key', kind: 'item', quantity: 1, droppedAt: null, claimedBy: null },
    { id: 'l1', name: 'Rope', kind: 'item', quantity: 1, droppedAt: 4, claimedBy: null },
  ],
}));
vi.mock('../../src/lib/tauriBridge.js', () => ({
  voiceEffectGet: vi.fn(async () => 'normal'),
  onVoiceEffect: vi.fn(async () => () => undefined),
  onSyncEvent: vi.fn(async () => () => undefined),
  chatSend: vi.fn(async (...args: unknown[]) => {
    sent.push(args);
  }),
  campaignApi: vi.fn(async (method: string, path: string, body?: unknown) => {
    if (method === 'GET' && path === 'loot') return shelf;
    if (method === 'GET') return { sessions: [], terms: [] };
    api.push({ call: `${method} ${path}`, body });
    return {};
  }),
  accountErrorMessage: (e: unknown) => String(e),
  panelOpen: vi.fn(),
}));
vi.mock('../../src/hooks/useAccount.js', () => ({
  useAccount: () => ({ status: { campaignId: 't1', userId: 'dm' } }),
}));
vi.mock('../../src/hooks/useRecallState.js', () => ({ useRecallState: () => null }));
vi.mock('../../src/hooks/useServerFeatures.js', () => ({
  useServerFeatures: () => ({ ai: true }),
}));
vi.mock('../../src/hooks/useVoiceCatalog.js', () => ({ useVoiceCatalog: () => undefined }));
const shown = vi.hoisted(() => [] as string[]);
vi.mock('../../src/lib/panelHost.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/panelHost.js')>()),
  showPanel: (target: string) => void shown.push(target),
}));

import { Composer } from '../../src/components/Composer.js';
import { useTableStore } from '../../src/lib/tableStore.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  sent.length = 0;
  api.length = 0;
  shown.length = 0;
  useTableStore.setState({
    members: [{ userId: 'dm', displayName: 'Dee', role: 'dm', online: true }] as never,
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const draw = (role: 'dm' | 'player') =>
  act(async () => {
    root.render(
      <Theme>
        <Composer selfId="dm" role={role} />
      </Theme>,
    );
  });
const area = () => host.querySelector('textarea') as HTMLTextAreaElement;
async function type(text: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
      area(),
      text,
    );
    area().dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 10));
  });
}
const submit = () =>
  act(async () => {
    host
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 10));
  });
const rows = () =>
  [...host.querySelectorAll('.vtt-palette li')].map((r) => r.querySelector('b')?.textContent);

describe('/loot prep and /loot drop in the composer', () => {
  it('prepares coin and an SRD item on the shelf, sending nothing to chat', async () => {
    await draw('dm');
    await type('/loot prep 50gp');
    await submit();
    await type('/loot prep Shortsword');
    await submit();
    expect(api.map((a) => a.call)).toEqual(['POST loot/prepared', 'POST loot/prepared']);
    expect(api[0]?.body).toEqual({ name: 'gp', kind: 'coin', quantity: 50, itemType: 'coin' });
    expect(api[1]?.body).toMatchObject({ srdId: expect.any(String) });
    expect(sent).toEqual([]);
    expect(area().value).toBe('');
  });

  it('lists only the shelf after /loot drop, and dropping a pick uses the prepared item', async () => {
    await draw('dm');
    await type('/loot drop ');
    expect(rows()).toEqual(['Ember Key']);
    await type('/loot drop Ember Key');
    await submit();
    expect(api).toEqual([{ call: 'POST loot/s1/drop', body: {} }]);
  });

  it('opens the inventory on Enter at /loot, even with the picker up', async () => {
    await draw('dm');
    await type('/loot');
    expect(rows().length).toBeGreaterThan(1);
    await act(async () => {
      area().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(shown).toEqual(['inventory']);
    expect(area().value).toBe('');
  });

  it('confirms a prepare with a toast that goes away by itself', async () => {
    await draw('dm');
    await type('/loot prep 50gp');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await act(async () => {
        host
          .querySelector('form')!
          .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      const toast = host.querySelector('.vtt-composer-toast');
      expect(toast?.getAttribute('role')).toBe('status');
      expect(toast?.textContent).toContain('Prepared');
      expect(host.querySelector('.vtt-composer-note')).toBeNull();
      await act(async () => void vi.advanceTimersByTime(4000));
      expect(host.querySelector('.vtt-composer-toast')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does nothing and shows nothing for a player', async () => {
    await draw('player');
    await type('/loot drop rope');
    expect(rows()).toEqual([]);
    await submit();
    expect(api).toEqual([]);
    expect(sent).toEqual([]);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(area().value).toBe('');
  });
});
