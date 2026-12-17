// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import type { LoreAnswer, LoreReviewItem } from '@vtt-chat-app/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LootBatch } from '../../../src/components/lore/LootBatch.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
let given: { ids: string[]; a: LoreAnswer }[];
let refuse: Set<string>;

const loot = (id: string, name: string, quantity = 1, description = '') =>
  ({
    id,
    kind: 'loot',
    name,
    description,
    quantity,
    sources: [{ id: 's1', title: 'Harbour scribbles' }],
    outOfDate: false,
  }) as LoreReviewItem;
const three = [
  loot('l1', 'Brass lantern', 2, 'Still warm.'),
  loot('l2', 'Rope'),
  loot('l3', 'Key'),
];

beforeEach(() => {
  given = [];
  refuse = new Set();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const draw = (items: LoreReviewItem[]) =>
  act(async () => {
    root.render(
      <Theme>
        <LootBatch
          items={items}
          busy={false}
          give={async (list, a) => {
            given.push({ ids: list.map((i) => i.id), a });
            return !list.some((i) => refuse.has(i.id));
          }}
        />
      </Theme>,
    );
  });
const boxes = () => [...document.querySelectorAll<HTMLElement>('[role="checkbox"]')];
const ticks = () => boxes().map((b) => b.getAttribute('aria-checked'));
const untick = (n: number) => act(async () => boxes()[n]!.click());
const submitButton = () =>
  [...document.querySelectorAll('button')].find((b) =>
    /^(Add|Decline) \d/.test(b.textContent ?? ''),
  )!;
const submit = () => act(async () => submitButton().click());
const submitLabel = () =>
  [...document.querySelectorAll('button')]
    .map((b) => b.textContent?.trim() ?? '')
    .find((t) => /^(Add|Decline) \d/.test(t));

describe('the Loot review as one screen of tick boxes', () => {
  it('shows every row ticked, with how many and what', async () => {
    await draw(three);
    expect(ticks()).toEqual(['true', 'true', 'true']);
    expect(document.body.textContent).toContain('2 × Brass lantern');
    expect(document.body.textContent).toContain('Still warm.');
    expect(document.body.textContent).toContain('Harbour scribbles');
  });

  it('says how many it will add and how many it will decline', async () => {
    await draw(three);
    expect(submitLabel()).toBe('Add 3');
    await untick(1);
    expect(submitLabel()).toBe('Add 2, decline 1');
  });

  it('accepts the ticked rows and declines the unticked ones, in that order', async () => {
    await draw(three);
    await untick(1);
    await submit();
    expect(given).toEqual([
      { ids: ['l1'], a: { answer: 'accept' } },
      { ids: ['l3'], a: { answer: 'accept' } },
      { ids: ['l2'], a: { answer: 'skip' } },
    ]);
  });

  it('answers the rest when one row is refused, and says so', async () => {
    refuse.add('l1');
    await draw(three);
    await submit();
    expect(given.map((g) => g.ids[0])).toEqual(['l1', 'l2', 'l3']);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('1');
  });

  it('does not start again when the button is pressed twice', async () => {
    await draw(three);
    await act(async () => {
      submitButton().click();
      submitButton().click();
    });
    expect(given.map((g) => g.ids[0])).toEqual(['l1', 'l2', 'l3']);
  });

  it('keeps the ticks on the other rows when a new row arrives', async () => {
    await draw(three);
    await untick(0);
    await draw([...three, loot('l4', 'Coin')]);
    expect(ticks()).toEqual(['false', 'true', 'true', 'true']);
  });
});
