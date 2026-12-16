// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** /voice, /scene and /sounds stop, and the headings on the command list. */
const did = vi.hoisted(() => [] as unknown[][]);
const state = vi.hoisted(() => ({ scene: 's1' as string | undefined, aside: false }));
vi.mock('../../src/lib/tauriBridge.js', () => ({
  chatSend: vi.fn(async (...args: unknown[]) => void did.push(['chat', ...args])),
  campaignApi: vi.fn(async (_m: string, path: string) =>
    path === 'soundboard/library'
      ? { boards: [], scenes: [{ id: 's1', name: 'Tavern' }] }
      : { loot: [], sessions: [], terms: [] },
  ),
  accountErrorMessage: (e: unknown) => String(e),
  panelOpen: vi.fn(async () => undefined),
  syncCommand: vi.fn(async (t: string, d: unknown) => void did.push([t, d])),
  voiceEffectSet: vi.fn(async (name: string) => void did.push(['voice', name])),
  voiceEffectGet: vi.fn(async () => 'normal'),
  onVoiceEffect: vi.fn(async () => () => undefined),
}));
vi.mock('../../src/hooks/useAccount.js', () => ({
  useAccount: () => ({ status: { campaignId: 't1', userId: 'dm' } }),
}));
vi.mock('../../src/hooks/useVoiceCatalog.js', () => ({
  useVoiceCatalog: () => ({ characters: [{ name: 'normal' }, { name: 'giant' }] }),
}));
vi.mock('../../src/hooks/useActiveScene.js', () => ({ useActiveScene: () => state.scene }));
vi.mock('../../src/hooks/useAsideOn.js', () => ({ useAsideOn: () => state.aside }));
vi.mock('../../src/hooks/useRecallState.js', () => ({ useRecallState: () => 'ready' }));
vi.mock('../../src/hooks/useServerFeatures.js', () => ({
  useServerFeatures: () => ({ ai: true, recording: true, bridge: false, playerMap: false }),
}));

import { Composer } from '../../src/components/Composer.js';
import { useTableStore } from '../../src/lib/tableStore.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  did.length = 0;
  state.scene = 's1';
  state.aside = false;
  localStorage.clear();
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
const draw = (role: 'dm' | 'player' = 'dm') =>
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
    await new Promise((r) => setTimeout(r, 10));
  });
const key = (k: string) =>
  act(async () => {
    area().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    await new Promise((r) => setTimeout(r, 10));
  });

describe('for the DM', () => {
  beforeEach(() => draw());

  it.each([
    ['/voice', [['voice', 'normal']]],
    ['/voice ', [['voice', 'normal']]],
    ['/voice gi', [['voice', 'giant']]],
    ['/scene', [['scene.stop', {}]]],
    ['/scene ', [['scene.stop', {}]]],
    ['/scene tav', [['scene.start', { sceneId: 's1' }]]],
    [
      '/sounds stop',
      [
        ['sound.stop', {}],
        ['scene.stop', {}],
        ['voice', 'normal'],
      ],
    ],
  ])('%j then Enter', async (typed, expected) => {
    await type(typed);
    await key('Enter');
    expect(did).toEqual(expected);
    expect(area().value).toBe('');
  });

  it('says so when there is no scene to stop', async () => {
    state.scene = undefined;
    await draw();
    await type('/scene');
    await key('Enter');
    expect(did).toEqual([]);
    expect(host.querySelector('[role="status"]')?.textContent).toContain('No scene is playing');
  });

  it('names a scene it does not know, and changes nothing', async () => {
    await type('/scene nosuch');
    await key('Enter');
    expect(did).toEqual([]);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('nosuch');
  });

  it.each(['/voice giant', '/scene Tavern'])(
    '%s is refused during a private talk',
    async (typed) => {
      state.aside = true;
      await draw();
      await type(typed);
      await key('Enter');
      expect(did).toEqual([]);
      expect(host.querySelector('[role="alert"]')?.textContent).toContain('private talk');
    },
  );

  it.each(['/voice', '/scene', '/sounds stop'])(
    '%s still works in a private talk',
    async (typed) => {
      state.aside = true;
      await draw();
      await type(typed);
      await key('Enter');
      expect(did.length).toBeGreaterThan(0);
    },
  );

  it('heads the list with its groups, once each, and only for a bare slash', async () => {
    await type('/');
    expect([...host.querySelectorAll('.vtt-palette-group')].map((e) => e.textContent)).toEqual([
      'In character',
      'Talk',
      'Loot',
      'Run the table',
      'Open',
      'Status',
    ]);
    expect(host.querySelectorAll('.vtt-palette [role="option"].vtt-palette-group')).toHaveLength(0);
    await type('/l');
    expect(host.querySelectorAll('.vtt-palette-group')).toHaveLength(0);
  });

  it('tags the DM’s commands', async () => {
    await type('/npc-s');
    expect(host.querySelector('.vtt-palette-dm')?.textContent).toBe('DM');
  });

  it('arrows move between commands, never onto a heading', async () => {
    await type('/');
    await key('ArrowDown');
    expect(host.querySelector('[aria-selected="true"] b')?.textContent).toContain('/npc-say');
  });
});

describe('for a player', () => {
  beforeEach(() => draw('player'));

  it.each(['/voice', '/voice giant', '/scene tavern', '/sounds stop'])(
    '%s does nothing',
    async (t) => {
      await type(t);
      await key('Enter');
      expect(did).toEqual([]);
    },
  );

  it('has no Run the table heading', async () => {
    await type('/');
    expect(host.textContent).not.toContain('Run the table');
  });
});
