// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import type { LoreReviewItem } from '@vtt-chat-app/shared';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LoreNoteDiff } from '../../../src/components/phone/lore/LoreNoteDiff.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const note = '## Places\nOld harbour.\n\n## People\nMa Tide.\nHer boat.\nHer cat.\nHer debts.';
const item = (
  id: string,
  section: string,
  before: string,
  after: string,
  over: Partial<Record<string, unknown>> = {},
) =>
  ({
    id,
    kind: 'notes',
    section,
    before,
    after,
    excerpts: [],
    sources: [{ id: 's1', title: 'town-notes' }],
    outOfDate: false,
    ...over,
  }) as LoreReviewItem;

let host: HTMLDivElement;
let root: Root;
let answers: { id: string; kind: string }[];

beforeEach(() => {
  answers = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const draw = (items: LoreReviewItem[], body = note) =>
  act(async () => {
    root.render(
      createElement(
        Theme,
        null,
        createElement(LoreNoteDiff, {
          body,
          items,
          onAnswer: (i: LoreReviewItem, kind: 'accept' | 'skip') =>
            void answers.push({ id: i.id, kind }),
        }),
      ),
    );
  });
const buttons = (name: string) =>
  [...host.querySelectorAll('button')].filter((b) => b.textContent?.trim() === name);
const click = (name: string, n = 0) => act(async () => buttons(name)[n]!.click());
const text = (selector: string) => [...host.querySelectorAll(selector)].map((e) => e.textContent);

describe('the phone Notes review as the whole note with each change marked', () => {
  it('shows an addition in green after the section’s own text', async () => {
    await draw([item('a', 'Places', 'Old harbour.', 'Old harbour.\n\nGreywick is cursed.')]);
    expect(text('.lore-added')).toEqual(['Greywick is cursed.']);
    expect(host.querySelector('.lore-removed')).toBeNull();
    expect(host.textContent).toContain('Old harbour.');
    expect(host.textContent).toContain('town-notes');
  });

  it('shows what is replaced in red, above the new text in green', async () => {
    await draw([item('a', 'Places', 'Old harbour.', 'A new harbour.')]);
    expect(text('.lore-removed')).toEqual(['Old harbour.']);
    expect(text('.lore-added')).toEqual(['A new harbour.']);
    const removed = host.querySelector('.lore-removed')!;
    const added = host.querySelector('.lore-added')!;
    expect(removed.compareDocumentPosition(added) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('folds a long run of unchanged text and opens it on a tap', async () => {
    await draw([item('a', 'Places', 'Old harbour.', 'Old harbour.\n\nx')]);
    expect(host.textContent).not.toContain('Her cat.');
    await click('5 unchanged lines');
    expect(host.textContent).toContain('Her cat.');
  });

  it('accepts one change and nothing else', async () => {
    await draw([
      item('a', 'Places', 'Old harbour.', 'Old harbour.\n\nx'),
      item('b', 'People', 'Ma Tide.', 'Ma Tide.\n\ny'),
    ]);
    await click('Accept', 1);
    expect(answers).toEqual([{ id: 'b', kind: 'accept' }]);
  });

  it('declines one change and nothing else', async () => {
    await draw([
      item('a', 'Places', 'Old harbour.', 'Old harbour.\n\nx'),
      item('b', 'People', 'Ma Tide.', 'Ma Tide.\n\ny'),
    ]);
    await click('Decline', 0);
    expect(answers).toEqual([{ id: 'a', kind: 'skip' }]);
  });

  it('cannot accept a change whose section has changed since, and says why', async () => {
    await draw([item('a', 'Places', 'Old harbour.', 'Old harbour.\n\nx', { outOfDate: true })]);
    expect(buttons('Accept')).toHaveLength(0);
    expect(buttons('Decline')).toHaveLength(1);
    expect(host.textContent).toContain('has changed since');
  });

  it('says which section each change is for, even when the heading is folded away', async () => {
    await draw([item('a', 'People', 'Ma Tide.', 'Ma Tide.\n\nx')]);
    expect(host.querySelector('.lore-change')?.textContent).toContain('People');
  });

  it('shows a section the note does not have yet with its heading', async () => {
    await draw([item('a', 'Premise', '', 'A siege.')]);
    expect(text('.lore-added')).toEqual(['## Premise\nA siege.']);
  });
});
