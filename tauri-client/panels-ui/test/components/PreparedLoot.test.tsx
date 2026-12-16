// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const calls: { call: string; body: unknown }[] = [];
vi.mock('../../src/lib/tauriBridge.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/tauriBridge.js')>()),
  campaignApi: vi.fn(async (method: string, path: string, body?: unknown) => {
    calls.push({ call: `${method} ${path}`, body });
    return {};
  }),
}));

import { PreparedLoot } from '../../src/components/PreparedLoot.js';
import type { LootItem } from '../../src/types/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
let changed = 0;
const item = (over: Partial<LootItem>): LootItem => ({
  id: 'i1',
  kind: 'item',
  itemType: 'other',
  rarity: null,
  srdId: null,
  name: 'Ember Key',
  description: 'Warm to the touch.',
  quantity: 1,
  claimedBy: null,
  claimedFor: null,
  split: null,
  droppedAt: null,
  ...over,
});
const draw = async (items: LootItem[]) => {
  await act(async () =>
    root.render(
      <Theme>
        <PreparedLoot items={items} onChanged={() => void (changed += 1)} />
      </Theme>,
    ),
  );
};
const byLabel = (label: string) => host.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const click = async (el: Element | null | undefined) => {
  await act(async () => {
    el?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 10));
  });
};
const typeInto = async (el: HTMLInputElement | null, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value);
    el?.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

beforeEach(() => {
  calls.length = 0;
  changed = 0;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the prepared shelf', () => {
  it('shows nothing when nothing is prepared', async () => {
    await draw([]);
    expect(host.textContent).toBe('');
  });

  it('lists what is prepared, with coin as an amount', async () => {
    await draw([
      item({}),
      item({ id: 'c1', kind: 'coin', itemType: 'coin', name: 'gp', quantity: 50 }),
    ]);
    expect(host.textContent).toContain('Prepared (2)');
    expect(host.textContent).toContain('Ember Key');
    expect(host.textContent).toContain('50 gp');
  });

  it('drops an entry as it is', async () => {
    await draw([item({})]);
    await click(byLabel('Drop Ember Key'));
    expect(calls).toEqual([{ call: 'POST loot/i1/drop', body: {} }]);
    expect(changed).toBe(1);
  });

  it('lets a custom item be reworded as it drops, but not an SRD one', async () => {
    await draw([item({}), item({ id: 'i2', name: 'Rope', srdId: 'rope' })]);
    expect(byLabel('Edit Rope')).toBeNull();
    await click(byLabel('Edit Ember Key'));
    await typeInto(host.querySelector('input[aria-label="Name"]'), 'The Ember Key');
    await click(byLabel('Drop Ember Key'));
    expect(calls).toEqual([
      {
        call: 'POST loot/i1/drop',
        body: { name: 'The Ember Key', description: 'Warm to the touch.' },
      },
    ]);
  });

  it('takes an entry off the shelf without dropping it', async () => {
    await draw([item({})]);
    await click(byLabel('Remove Ember Key from the shelf'));
    expect(calls).toEqual([{ call: 'DELETE loot/i1', body: undefined }]);
  });
});
