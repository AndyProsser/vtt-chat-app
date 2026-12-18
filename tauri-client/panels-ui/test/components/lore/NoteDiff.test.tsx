// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import type { LoreAnswer, LoreReviewItem } from '@vtt-chat-app/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NoteDiff } from '../../../src/components/lore/NoteDiff.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
let answers: { id: string; a: LoreAnswer }[];
let rebuilt: number;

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
    sources: [{ id: 's1', title: 'Harbour scribbles' }],
    outOfDate: false,
    ...over,
  }) as LoreReviewItem;

beforeEach(() => {
  answers = [];
  rebuilt = 0;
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
      <Theme>
        <NoteDiff
          body={body}
          items={items}
          onAnswer={(i, a) => void answers.push({ id: i.id, a })}
          onBuildAgain={() => void rebuilt++}
        />
      </Theme>,
    );
  });
const buttons = (name: string) =>
  [...document.querySelectorAll('button')].filter(
    (b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name,
  );
const click = (name: string, n = 0) => act(async () => buttons(name)[n]!.click());
const text = (selector: string) =>
  [...document.querySelectorAll(selector)].map((e) => e.textContent);

describe('the Notes review as the whole note with each change marked', () => {
  it('shows an addition in green after the section’s own text', async () => {
    await draw([item('a', 'Places', 'Old harbour.', 'Old harbour.\n\nGreywick is cursed.')]);
    expect(text('.vtt-lore-added')).toEqual(['Greywick is cursed.']);
    expect(document.querySelector('.vtt-lore-removed')).toBeNull();
    expect(document.body.textContent).toContain('Old harbour.');
    expect(document.body.textContent).toContain('Harbour scribbles');
  });

  it('shows what is replaced in red, above the new text in green', async () => {
    await draw([item('a', 'Places', 'Old harbour.', 'A new harbour.')]);
    expect(text('.vtt-lore-removed')).toEqual(['Old harbour.']);
    expect(text('.vtt-lore-added')).toEqual(['A new harbour.']);
    const removed = document.querySelector('.vtt-lore-removed')!;
    const added = document.querySelector('.vtt-lore-added')!;
    expect(removed.compareDocumentPosition(added) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('folds a long run of unchanged text and opens it on a tap', async () => {
    await draw([item('a', 'Places', 'Old harbour.', 'Old harbour.\n\nx')]);
    expect(document.body.textContent).not.toContain('Her cat.');
    await click('5 unchanged lines');
    expect(document.body.textContent).toContain('Her cat.');
  });

  it('accepts one change and nothing else', async () => {
    await draw([
      item('a', 'Places', 'Old harbour.', 'Old harbour.\n\nx'),
      item('b', 'People', 'Ma Tide.', 'Ma Tide.\n\ny'),
    ]);
    await click('Accept', 1);
    expect(answers).toEqual([{ id: 'b', a: { answer: 'accept' } }]);
  });

  it('declines one change, which sends the skip answer', async () => {
    await draw([item('a', 'Places', 'Old harbour.', 'Old harbour.\n\nx')]);
    expect(buttons('Skip')).toHaveLength(0);
    await click('Decline');
    expect(answers).toEqual([{ id: 'a', a: { answer: 'skip' } }]);
  });

  it('offers to build again, not to accept, when the section has changed since', async () => {
    await draw([item('a', 'Places', 'Old harbour.', 'Old harbour.\n\nx', { outOfDate: true })]);
    expect(buttons('Accept')).toHaveLength(0);
    await click('Transmute again');
    expect(rebuilt).toBe(1);
    expect(answers).toEqual([]);
  });

  it('shows a section the note does not have yet with its heading', async () => {
    await draw([item('a', 'Premise', '', 'A siege.')]);
    expect(text('.vtt-lore-added')).toEqual(['## Premise\nA siege.']);
  });

  it('says which section each change is for, even when the heading is folded away', async () => {
    await draw([item('a', 'People', 'Ma Tide.', 'Ma Tide.\n\nx')]);
    expect(document.querySelector('.vtt-lore-change')?.textContent).toContain('People');
  });

  it('does not say the DM changed the section, because a contradiction answered first can too', async () => {
    await draw([item('a', 'Places', 'Old harbour.', 'Old harbour.\n\nx', { outOfDate: true })]);
    expect(document.body.textContent).toContain('has changed since');
    expect(document.body.textContent).not.toContain('you have changed');
  });

  it('can show the note as it will read with the changes made', async () => {
    await draw([item('a', 'Places', 'Old harbour.', 'A new harbour.')]);
    await click('Rendered');
    const shown = document.querySelector('.vtt-lore-rendered')!.textContent;
    expect(shown).toContain('A new harbour.');
    expect(shown).not.toContain('Old harbour.');
    expect(document.querySelector('.vtt-lore-change')).toBeNull();
  });
});
