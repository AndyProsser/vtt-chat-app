// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The commands that only open something the app already has: /handouts, /history, /sounds, /recall, /campaign. */
const sent = vi.hoisted(() => [] as unknown[][]);
const shown = vi.hoisted(() => [] as string[]);
const windows = vi.hoisted(() => [] as string[]);
const table = vi.hoisted(() => ({ recall: 'ready' as string | null, ai: true }));
vi.mock('../../src/lib/tauriBridge.js', () => ({
  voiceEffectGet: vi.fn(async () => 'normal'),
  onVoiceEffect: vi.fn(async () => () => undefined),
  onSyncEvent: vi.fn(async () => () => undefined),
  chatSend: vi.fn(async (...args: unknown[]) => void sent.push(args)),
  campaignApi: vi.fn(async () => ({ loot: [], sessions: [], terms: [] })),
  accountErrorMessage: (e: unknown) => String(e),
  panelOpen: vi.fn(async (name: string) => void windows.push(name)),
}));
vi.mock('../../src/hooks/useAccount.js', () => ({
  useAccount: () => ({ status: { campaignId: 't1', userId: 'dm' } }),
}));
vi.mock('../../src/hooks/useVoiceCatalog.js', () => ({ useVoiceCatalog: () => undefined }));
vi.mock('../../src/hooks/useRecallState.js', () => ({ useRecallState: () => table.recall }));
vi.mock('../../src/hooks/useServerFeatures.js', () => ({
  useServerFeatures: () => ({ ai: table.ai, recording: true, bridge: false, playerMap: false }),
}));
vi.mock('../../src/lib/panelHost.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/panelHost.js')>()),
  showPanel: (target: string) => void shown.push(target),
}));

import { Composer } from '../../src/components/Composer.js';
import { notesRequestWaiting } from '../../src/lib/notesRequest.js';
import { usePanelHost } from '../../src/lib/panelHost.js';
import { peekRecallQuery } from '../../src/lib/recallRequest.js';
import { useTableStore } from '../../src/lib/tableStore.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  sent.length = shown.length = windows.length = 0;
  table.recall = 'ready';
  table.ai = true;
  localStorage.clear();
  usePanelHost.setState({ effectsOpen: false });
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
const type = (text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
      area(),
      text,
    );
    area().dispatchEvent(new Event('input', { bubbles: true }));
  });
const enter = () =>
  act(async () => {
    area().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((r) => setTimeout(r, 10));
  });
const offered = () =>
  [...host.querySelectorAll('.vtt-palette li b')].map((b) => b.textContent ?? '');

describe('for the DM', () => {
  beforeEach(() => draw('dm'));

  it.each([
    ['/handouts', 'handouts'],
    ['/history', 'history'],
    ['/campaign', 'campaign'],
  ])('%s opens %s on one Enter', async (typed, panel) => {
    await type(typed);
    await enter();
    expect(shown).toEqual([panel]);
    expect(sent).toEqual([]);
    expect(area().value).toBe('');
  });

  it('/campaign asks for the Notes tab', async () => {
    await type('/campaign');
    await enter();
    expect(notesRequestWaiting()).toBe(true);
  });

  it('/sounds opens the sound drawer', async () => {
    await type('/sounds');
    await enter();
    expect(usePanelHost.getState().effectsOpen).toBe(true);
  });

  it('/recall opens Recall, with the words if there were any', async () => {
    await type('/recall the trader with the cart');
    await enter();
    expect(windows).toEqual(['recall']);
    expect(peekRecallQuery()).toBe('the trader with the cart');
  });

  it('/recall says so, and opens nothing, when the table has no Recall', async () => {
    table.recall = 'off';
    await draw('dm');
    await type('/recall cart');
    await enter();
    expect(windows).toEqual([]);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Recall');
  });

  it('/campaign map opens the map in its own window', async () => {
    await type('/campaign map');
    await enter();
    expect(windows).toEqual(['map']);
    expect(shown).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('a form that is not built yet is explained and not sent', async () => {
    await type('/campaign atlas');
    await enter();
    expect(shown).toEqual([]);
    expect(sent).toEqual([]);
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
  });

  it.each(['/hand', '/hist', '/sou', '/rec', '/camp'])('%s is offered', async (typed) => {
    await type(typed);
    expect(offered().some((label) => label.startsWith(typed))).toBe(true);
  });

  it('/recall is not offered on a server without AI', async () => {
    table.ai = false;
    await draw('dm');
    await type('/rec');
    expect(offered()).toEqual([]);
  });
});

describe('for a player', () => {
  beforeEach(() => draw('player'));

  it.each([
    ['/handouts', 'handouts'],
    ['/history', 'history'],
  ])('%s opens %s', async (typed, panel) => {
    await type(typed);
    await enter();
    expect(shown).toEqual([panel]);
  });

  it.each(['/sounds', '/recall cart', '/campaign', '/campaign map', '/handouts share @all'])(
    '%s does nothing and shows nothing',
    async (typed) => {
      await type(typed);
      await enter();
      expect(shown).toEqual([]);
      expect(windows).toEqual([]);
      expect(sent).toEqual([]);
      expect(usePanelHost.getState().effectsOpen).toBe(false);
      expect(host.querySelector('[role="alert"]')).toBeNull();
    },
  );

  it.each(['/sou', '/rec', '/camp'])('%s is not offered', async (typed) => {
    await type(typed);
    expect(offered()).toEqual([]);
  });
});
