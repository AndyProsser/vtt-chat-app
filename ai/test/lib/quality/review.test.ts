import { describe, expect, it } from 'vitest';

import { createLadder, type Rung } from '../../../src/lib/quality/ladder.js';
import { reviewTale } from '../../../src/lib/quality/review.js';

const notes = ['## Events\n- Hesper Doyle hired the party to find the Tallow Ledger.'];
const tale =
  'Hesper Doyle hired the party. The city was quiet that night. They agreed to find the Tallow Ledger. A storm broke over the harbour. The party set out at dawn.';

const reviewer = (answer: string | Error): Rung & { calls: string[] } => {
  const calls: string[] = [];
  return {
    model: 'llama',
    calls,
    generate: async (p) => {
      calls.push(p);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
};

describe('reviewTale', () => {
  it('leaves the tale byte for byte when the reviewer finds nothing', async () => {
    const r = await reviewTale(createLadder([reviewer('NONE')]), tale, notes);
    expect(r).toEqual({ text: tale, removed: [] });
  });

  it('removes only the sentence the reviewer lists', async () => {
    const r = await reviewTale(
      createLadder([reviewer('- A storm broke over the harbour.')]),
      tale,
      notes,
    );
    expect(r.removed).toEqual(['A storm broke over the harbour.']);
    expect(r.text).not.toContain('storm');
    expect(r.text).toContain('Hesper Doyle hired the party.');
    expect(r.text).toContain('The party set out at dawn.');
  });

  describe('takes what it can use from a loose answer (0.8.3: the 10x VM run refused every review)', () => {
    it('skips a lead-in line', async () => {
      const r = await reviewTale(
        createLadder([
          reviewer('Here are the unsupported sentences:\n- A storm broke over the harbour.'),
        ]),
        tale,
        notes,
      );
      expect(r.removed).toEqual(['A storm broke over the harbour.']);
    });

    it('reads a sentence that comes with its reason', async () => {
      const r = await reviewTale(
        createLadder([
          reviewer('1. "A storm broke over the harbour." — the notes never mention a storm'),
        ]),
        tale,
        notes,
      );
      expect(r.removed).toEqual(['A storm broke over the harbour.']);
    });

    it('cuts the sentences it can find and ignores a line it cannot', async () => {
      const r = await reviewTale(
        createLadder([reviewer('A storm broke over the harbour.\nThe dragon burned the hall.')]),
        tale,
        notes,
      );
      expect(r.removed).toEqual(['A storm broke over the harbour.']);
    });

    it('takes NONE with an explanation as NONE, without asking again', async () => {
      const rung = reviewer('NONE. Every fact in the story is in the notes.');
      const r = await reviewTale(createLadder([rung]), tale, notes);
      expect(r).toEqual({ text: tale, removed: [] });
      expect(rung.calls).toHaveLength(1);
    });
  });

  it('leaves the tale alone when the reviewer answers in prose instead of the list', async () => {
    const r = await reviewTale(
      createLadder([
        reviewer('I think the tale is rather good overall, though a little dramatic.'),
      ]),
      tale,
      notes,
    );
    expect(r.text).toBe(tale);
  });

  it('leaves the tale alone when the reviewer lists a sentence the tale does not hold', async () => {
    const r = await reviewTale(
      createLadder([reviewer('The dragon burned the hall.')]),
      tale,
      notes,
    );
    expect(r).toEqual({ text: tale, removed: [] });
  });

  it('leaves the tale alone when no reviewer answers', async () => {
    const r = await reviewTale(
      createLadder([reviewer(new Error('ollama: prediction aborted, token repeat limit reached'))]),
      tale,
      notes,
    );
    expect(r.text).toBe(tale);
  });

  it('writes the tale again once when more than a quarter of it is unsupported', async () => {
    const list = 'The city was quiet that night.\nA storm broke over the harbour.';
    const r = await reviewTale(
      createLadder([reviewer(list)]),
      tale,
      notes,
      async () => 'A fresh tale.',
    );
    expect(r.text).toBe('A fresh tale.');
    expect(r.removed).toHaveLength(2);
  });

  it('cuts instead when there is nothing to write again with', async () => {
    const list = 'The city was quiet that night.\nA storm broke over the harbour.';
    const r = await reviewTale(createLadder([reviewer(list)]), tale, notes);
    expect(r.text).toBe(
      'Hesper Doyle hired the party. They agreed to find the Tallow Ledger. The party set out at dawn.',
    );
  });
});
