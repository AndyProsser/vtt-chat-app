// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sent = vi.hoisted(() => [] as unknown[][]);
vi.mock('../../src/lib/tauriBridge.js', () => ({
  voiceEffectGet: vi.fn(async () => 'normal'),
  onVoiceEffect: vi.fn(async () => () => undefined),
  onSyncEvent: vi.fn(async () => () => undefined),
  chatSend: vi.fn(async (...args: unknown[]) => {
    sent.push(args);
  }),
  campaignApi: vi.fn(async () => ({ loot: [], sessions: [] })),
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

import { Composer } from '../../src/components/Composer.js';
import { loadNpcNames, rememberNpc } from '../../src/lib/npcNames.js';
import { useTableStore } from '../../src/lib/tableStore.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  sent.length = 0;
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
async function type(text: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    set.call(area(), text);
    area().dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const rows = () => [...host.querySelectorAll('.vtt-palette li')];

describe('remembering the characters the DM speaks as', () => {
  it('remembers a character once a line is sent as them, with the language', async () => {
    await draw();
    await type('/npc-say Elvish Mother Tidewarden "Welcome."');
    await act(async () => {
      host
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(sent[0]?.slice(0, 5)).toEqual([
      'Welcome.',
      undefined,
      'say',
      'elvish',
      'Mother Tidewarden',
    ]);
    expect(loadNpcNames('t1').map((n) => [n.name, n.lang])).toEqual([
      ['Mother Tidewarden', 'elvish'],
    ]);
  });

  it('offers them after /npc, and picking one fills the name, the language and the opening quote', async () => {
    rememberNpc('t1', 'Gary the Grumpy Gnome', 'gnomish', 1);
    await draw();
    await type('/npc ');
    const labels = rows().map((r) => r.querySelector('b')?.textContent);
    expect(labels[0]).toBe('Gary the Grumpy Gnome');
    await act(async () => {
      rows()[0]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    });
    expect(area().value).toBe('/npc-say Gnomish Gary the Grumpy Gnome "');
  });

  it('forgets one with its X, without picking it', async () => {
    rememberNpc('t1', 'Gary', undefined, 1);
    rememberNpc('t1', 'Pete', undefined, 2);
    await draw();
    await type('/npc ');
    const x = host.querySelector('button[aria-label="Forget Pete"]') as HTMLElement;
    expect(x).not.toBeNull();
    await act(async () => {
      x.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    });
    expect(loadNpcNames('t1').map((n) => n.name)).toEqual(['Gary']);
    expect(area().value).toBe('/npc ');
    expect(host.querySelector('button[aria-label="Forget Pete"]')).toBeNull();
    expect(host.querySelector('button[aria-label="Forget Gary"]')).not.toBeNull();
  });

  it('offers none of it to a player', async () => {
    rememberNpc('t1', 'Gary', undefined, 1);
    await draw('player');
    await type('/npc ');
    expect(host.querySelector('button[aria-label^="Forget"]')).toBeNull();
  });
});
