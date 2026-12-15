import { describe, expect, it } from 'vitest';

import { parseTitle, titleTale } from '../../../src/lib/records/taleTitle.js';

describe('parseTitle', () => {
  it.each([
    ['The Weeping Anchor', 'The Weeping Anchor'],
    ['# The Weeping Anchor\n', 'The Weeping Anchor'],
    ['**"The Weeping Anchor."**', 'The Weeping Anchor'],
    ['Title: The Weeping Anchor', 'The Weeping Anchor'],
    ['<think>hm, a harbour</think>\nThe Weeping Anchor', 'The Weeping Anchor'],
  ])('reads %j', (answer, title) => {
    expect(parseTitle(answer)).toBe(title);
  });

  it.each([
    [''],
    ['   \n  '],
    ['Here is a title for the session:'],
    ['The party went down to the harbour and found that the anchor was weeping again'],
  ])('refuses %j', (answer) => {
    expect(parseTitle(answer)).toBeNull();
  });
});

describe('titleTale', () => {
  const tale = 'The harbour bell rang at dusk.';

  it('adds a heading the History screens read, and leaves the tale as it was', async () => {
    const asked: string[] = [];
    const done = await titleTale(async (p) => {
      asked.push(p);
      return 'The Weeping Anchor';
    }, tale);
    expect(done).toEqual({ text: `# The Weeping Anchor\n\n${tale}`, modelCalls: 1 });
    expect(asked[0]).toContain(tale);
  });

  it('asks no model about a tale that already has a title', async () => {
    const titled = `# The Sunken Bell\n\n${tale}`;
    const done = await titleTale(async () => {
      throw new Error('asked');
    }, titled);
    expect(done).toEqual({ text: titled, modelCalls: 0 });
  });

  it('tries twice, then leaves the tale untitled', async () => {
    const done = await titleTale(async () => '', tale);
    expect(done).toEqual({ text: tale, modelCalls: 2 });
  });
});
