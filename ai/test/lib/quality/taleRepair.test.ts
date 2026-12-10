import { describe, expect, it } from 'vitest';

import { createLadder, type Rung } from '../../../src/lib/quality/ladder.js';
import { writeFromNotes } from '../../../src/lib/summarise.js';
import { SCRIBE_SAMPLING } from '../../../src/consts/index.js';

const notes = ['## Events\n- Hesper Doyle hired the party to find the Tallow Ledger.'];
const known = ['Garrick'];

const rung = (model: string, answer: (prompt: string) => string): Rung & { calls: string[] } => {
  const calls: string[] = [];
  return {
    model,
    calls,
    generate: async (prompt) => {
      calls.push(prompt);
      return answer(prompt);
    },
  };
};

describe('writeFromNotes with a ladder', () => {
  it('writes the tale again once, told what not to name, when it named something the notes never held', async () => {
    const bard = rung('qwen', (p) =>
      p.includes('Elara')
        ? 'Hesper Doyle hired the party. They set off at once.'
        : 'Hesper Doyle hired the party. Elara warned them to be careful, and Hesper thanked Elara.',
    );
    const ladder = createLadder([bard], { base: SCRIBE_SAMPLING });
    const result = await writeFromNotes(async () => 'unused', notes, {
      kind: 'session',
      storyLadder: ladder,
      known,
    });
    expect(bard.calls).toHaveLength(2);
    expect(result.text).not.toContain('Elara');
    expect(ladder.repairs.counts.ungrounded).toBe(1);
  });

  it('cuts the sentences that still name it, and never returns a tale with the name in it', async () => {
    const bard = rung(
      'qwen',
      () => 'Hesper Doyle hired the party. Elara warned them. The party left. They waved to Elara.',
    );
    const result = await writeFromNotes(async () => 'unused', notes, {
      kind: 'session',
      storyLadder: createLadder([bard]),
      known,
    });
    expect(result.text).not.toContain('Elara');
    expect(result.text).toContain('Hesper Doyle hired the party.');
    expect(result.text).toContain('The party left.');
  });

  it('leaves a clean tale alone, one call', async () => {
    const bard = rung('qwen', () => 'Hesper Doyle hired the party, and Garrick prayed.');
    const result = await writeFromNotes(async () => 'unused', notes, {
      kind: 'session',
      storyLadder: createLadder([bard]),
      known,
    });
    expect(bard.calls).toHaveLength(1);
    expect(result.text).toContain('Garrick');
  });
  it('has a second model review the tale and cut the sentence the notes do not support', async () => {
    const bard = rung(
      'qwen',
      () =>
        'Hesper Doyle hired the party. A storm broke over the harbour. They left at dawn. The road was long. They reached the quay by dusk.',
    );
    const reviewer = rung('llama', () => 'A storm broke over the harbour.');
    const result = await writeFromNotes(async () => 'unused', notes, {
      kind: 'session',
      storyLadder: createLadder([bard]),
      reviewLadder: createLadder([reviewer]),
      known,
    });
    expect(reviewer.calls).toHaveLength(1);
    expect(result.text).not.toContain('storm');
    expect(result.text).toContain('They left at dawn.');
  });
});
