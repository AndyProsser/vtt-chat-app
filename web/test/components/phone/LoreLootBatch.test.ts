// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import type { LoreReviewItem } from '@vtt-chat-app/shared';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LoreLootBatch } from '../../../src/components/phone/lore/LoreLootBatch.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const loot = (id: string, name: string, quantity = 1, description = '') =>
  ({
    id,
    kind: 'loot',
    name,
    description,
    quantity,
    sources: [{ id: 's1', title: 'town-notes' }],
    outOfDate: false,
  }) as LoreReviewItem;
const three = [
  loot('l1', 'Brass lantern', 2, 'Still warm.'),
  loot('l2', 'Rope'),
  loot('l3', 'Key'),
];

let host: HTMLDivElement;
let root: Root;
let posts: { id: string; body: unknown }[];
let statusFor: Record<string, number>;
let done: number;

beforeEach(() => {
  posts = [];
  statusFor = {};
  done = 0;
  vi.stubGlobal('fetch', async (url: string, init?: { body?: string }) => {
    const id = url.split('/').pop()!;
    posts.push({ id, body: JSON.parse(init?.body ?? '{}') });
    const status = statusFor[id] ?? 204;
    return status === 204
      ? new Response(null, { status })
      : new Response(JSON.stringify({ message: 'that did not work' }), { status });
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const draw = (items: LoreReviewItem[]) =>
  act(async () => {
    root.render(
      createElement(
        Theme,
        null,
        createElement(LoreLootBatch, { campaignId: 'c', items, onDone: () => void done++ }),
      ),
    );
  });
const boxes = () => [...host.querySelectorAll<HTMLElement>('[role="checkbox"]')];
const ticks = () => boxes().map((b) => b.getAttribute('aria-checked'));
const untick = (n: number) => act(async () => boxes()[n]!.click());
const submitButton = () =>
  [...host.querySelectorAll('button')].find((b) => /^(Add|Decline) \d/.test(b.textContent ?? ''))!;
const submit = () => act(async () => submitButton().click());

describe('the phone Loot review as one screen of tick boxes', () => {
  it('shows every row ticked, with how many and what', async () => {
    await draw(three);
    expect(ticks()).toEqual(['true', 'true', 'true']);
    expect(host.textContent).toContain('2 × Brass lantern');
    expect(host.textContent).toContain('Still warm.');
    expect(host.textContent).toContain('town-notes');
  });

  it('says how many it will add and how many it will decline', async () => {
    await draw(three);
    expect(submitButton().textContent).toBe('Add 3');
    await untick(1);
    expect(submitButton().textContent).toBe('Add 2, decline 1');
  });

  it('adds the ticked rows and declines the unticked ones, in that order', async () => {
    await draw(three);
    await untick(1);
    await submit();
    expect(posts).toEqual([
      { id: 'l1', body: { answer: 'accept' } },
      { id: 'l3', body: { answer: 'accept' } },
      { id: 'l2', body: { answer: 'skip' } },
    ]);
    expect(done).toBe(1);
  });

  it('answers the rest when one row fails, and says so', async () => {
    statusFor.l1 = 500;
    await draw(three);
    await submit();
    expect(posts.map((p) => p.id)).toEqual(['l1', 'l2', 'l3']);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('1');
  });

  it('does not call a row answered on another device an error', async () => {
    statusFor.l2 = 409;
    await draw(three);
    await submit();
    expect(posts.map((p) => p.id)).toEqual(['l1', 'l2', 'l3']);
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it('keeps the ticks on the other rows when a new row arrives', async () => {
    await draw(three);
    await untick(0);
    await draw([...three, loot('l4', 'Coin')]);
    expect(ticks()).toEqual(['false', 'true', 'true', 'true']);
  });
});
