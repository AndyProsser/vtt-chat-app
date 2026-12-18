// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import type { LoreReviewItem } from '@vtt-chat-app/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LootCard } from '../../../src/components/lore/LootCard.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;

const loot = (quantity: number, description: string) =>
  ({
    id: 'l1',
    kind: 'loot',
    name: 'Brass lantern',
    description,
    quantity,
    sources: [{ id: 's1', title: 'Harbour scribbles' }],
    outOfDate: false,
  }) as Extract<LoreReviewItem, { kind: 'loot' }>;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const draw = (item: Extract<LoreReviewItem, { kind: 'loot' }>, calls: string[]) =>
  act(async () => {
    root.render(
      <Theme>
        <LootCard
          item={item}
          onAccept={() => calls.push('accept')}
          onDecline={() => calls.push('decline')}
        />
      </Theme>,
    );
  });
const press = (label: string) =>
  act(async () => document.querySelector<HTMLElement>(`[aria-label="${label}"]`)!.click());

describe('a loot suggestion', () => {
  it('shows the name, quantity, description and where it came from', async () => {
    await draw(loot(2, 'Still warm.'), []);
    expect(host.textContent).toContain('2 × Brass lantern');
    expect(host.textContent).toContain('Still warm.');
    expect(host.textContent).toContain('Harbour scribbles');
  });

  it('shows a single item by its name alone', async () => {
    await draw(loot(1, ''), []);
    expect(host.querySelector('b')!.textContent).toBe('Brass lantern');
  });

  it('is accepted or declined with the icons', async () => {
    const calls: string[] = [];
    await draw(loot(1, ''), calls);
    await press('Accept');
    await press('Decline');
    expect(calls).toEqual(['accept', 'decline']);
  });
});
