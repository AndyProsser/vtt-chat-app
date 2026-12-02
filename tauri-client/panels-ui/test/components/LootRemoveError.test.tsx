import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const CLAIMED_MESSAGE =
  'a player has claimed this on their character sheet, so it cannot be removed';
let item: Record<string, unknown> = {
  id: 'l1',
  kind: 'item',
  itemType: 'weapon',
  rarity: null,
  srdId: null,
  name: 'Sunblade',
  description: '',
  quantity: 1,
  claimedBy: 'u2',
  claimedFor: 'self',
  split: null,
};
const members = [
  {
    userId: 'u1',
    displayName: 'Andy',
    role: 'dm',
    character: null,
    online: true,
    inVoice: false,
    muted: true,
    status: 'online',
  },
  {
    userId: 'u2',
    displayName: 'Liath',
    role: 'player',
    character: { name: 'Liath' },
    online: true,
    inVoice: false,
    muted: true,
    status: 'online',
  },
];

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (command: string, args?: { path?: string; method?: string }) => {
    if (command === 'account_status')
      return {
        signedIn: true,
        server: 'https://x.test',
        campaignId: 'c1',
        userId: 'u1',
        displayName: 'Andy',
        campaigns: [
          { id: 'c1', name: 'T', role: 'dm', description: '', allowJoin: true, bard: 'tavern' },
        ],
      };
    if (command === 'panel_hydrate')
      return { snapshot: { t: 'snapshot', d: { members } }, events: [] };
    if (command === 'campaign_api' && args?.path === 'loot' && args.method === 'GET')
      return { loot: [item] };
    if (command === 'campaign_api' && args?.method === 'DELETE')
      throw { code: 'conflict', message: CLAIMED_MESSAGE };
    return {};
  }),
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => undefined) }));

import { LootPanel } from '../../src/components/LootPanel.js';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { ResizeObserver: Observer, IntersectionObserver: Observer });
});
const hosts: HTMLElement[] = [];
afterEach(() => hosts.splice(0).forEach((h) => h.remove()));

async function draw(): Promise<HTMLElement> {
  const host = document.createElement('div');
  document.body.append(host);
  hosts.push(host);
  await act(async () => {
    createRoot(host).render(
      <Theme>
        <LootPanel />
      </Theme>,
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  const taken = [...host.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) =>
    /taken/i.test(t.textContent ?? ''),
  );
  await act(async () => {
    taken?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  });
  return host;
}

describe('the Remove button on a claimed item', () => {
  const removeIn = async () =>
    [...(await draw()).querySelectorAll<HTMLButtonElement>('.vtt-loot button')].find((b) =>
      /remove/i.test(b.getAttribute('aria-label') ?? ''),
    );

  it('is disabled, with the reason, when the server says it is claimed on a sheet', async () => {
    item = { ...item, locked: true };
    const remove = await removeIn();
    expect(remove?.disabled || remove?.getAttribute('aria-disabled') === 'true').toBe(true);
    expect(remove?.getAttribute('aria-label')).toMatch(/claimed/i);
  });

  it('stays usable for an item nobody has claimed', async () => {
    item = { ...item, locked: false };
    const remove = await removeIn();
    expect(remove?.disabled).toBe(false);
    expect(remove?.getAttribute('aria-disabled')).not.toBe('true');
  });
});

describe('removing a claimed item as the DM', () => {
  it('says why right at the item, where a long list cannot hide it', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    hosts.push(host);
    await act(async () => {
      createRoot(host).render(
        <Theme>
          <LootPanel />
        </Theme>,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    // The claimed item is under Taken, not on the default tab.
    const taken = [...host.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) =>
      /taken/i.test(t.textContent ?? ''),
    );
    await act(async () => {
      taken?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    });
    const remove = host.querySelector<HTMLElement>('button[aria-label="Remove it"]');
    expect(remove).not.toBeNull();
    await act(async () => {
      remove?.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    const row = remove?.closest('.vtt-loot');
    expect(row?.querySelector('[role="alert"]')?.textContent).toContain('claimed');
  });
});
