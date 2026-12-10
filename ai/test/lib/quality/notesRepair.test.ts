import { describe, expect, it } from 'vitest';

import { NOTHING_OF_NOTE } from '../../../src/lib/quality/contentGate.js';
import { createLadder, type Rung } from '../../../src/lib/quality/ladder.js';
import { takeNotes } from '../../../src/lib/summarise.js';
import type { Utterance } from '../../../src/types/index.js';

const ABORT = 'ollama: prediction aborted, token repeat limit reached';

const said = (n: number, text: string): Utterance => ({
  speaker: { id: 'dm', name: 'Hollis' },
  startMs: n * 20_000,
  endMs: n * 20_000 + 15_000,
  text,
});

/** Enough talk to be worth asking a model about (more than 60 words). */
const session = (): Utterance[] => [
  said(
    0,
    'Hesper Doyle says thank you for coming, please sit, and do not touch the thread because it is more expensive than you are, she says to the party.',
  ),
  said(
    1,
    'Hesper Doyle explains that five winters ago a warehouse on the Lantern Quay burned and eleven people died inside it and she never believed it was an accident.',
  ),
  said(
    2,
    'The Tallow Ledger recorded three years of tallow and lamp oil sales and Hesper Doyle offers four hundred gold for the guildmaster commission to find it.',
  ),
  said(
    3,
    'The party accepts the commission and decides to begin with the City Watch, so they leave the Weavers Hall and walk down to the Lantern Quay.',
  ),
];

const GOOD = `## Events
- Hesper Doyle hired the party to find the Tallow Ledger.
- The party accepted the commission and went to the Lantern Quay.
## Non-player characters
- Hesper Doyle: the guildmaster who offered four hundred gold.`;

const INVENTED = `## Events
- The party entered the ancient temple.
## Non-player characters
- The old wizard named himself Thaddeus.
## Locations
- The party went to the Temple of Whispers.
## Character moments
- Kaelen showed bravery by protecting the healer.
## Memorable quotes
- "We must be careful," said Elara.`;

const rung = (
  model: string,
  answer: (prompt: string, n: number) => string | Error,
): Rung & { calls: string[] } => {
  const calls: string[] = [];
  return {
    model,
    calls,
    generate: async (prompt) => {
      calls.push(prompt);
      const r = answer(prompt, calls.length);
      if (r instanceof Error) throw r;
      return r;
    },
  };
};

describe('takeNotes with a ladder', () => {
  it('asks no model about a stretch with one line in it (the first stress run)', async () => {
    const model = rung('qwen', () => INVENTED);
    const ladder = createLadder([model]);
    const result = await takeNotes(
      async () => 'unused',
      [said(0, 'We are recording. Welcome, everyone.')],
      {
        ladder,
        known: [],
      },
    );
    expect(model.calls).toHaveLength(0);
    expect(result.notes).toEqual([NOTHING_OF_NOTE]);
    expect(result.modelCalls).toBe(0);
  });

  it('refuses invented notes, asks again, and keeps only what the transcript holds', async () => {
    const model = rung('qwen', (_p, n) => (n === 1 ? INVENTED : GOOD));
    const ladder = createLadder([model]);
    const result = await takeNotes(async () => 'unused', session(), { ladder, known: [] });
    const text = result.notes.join('\n');
    expect(text).not.toMatch(/Elara|Thaddeus|Temple of Whispers|Kaelen/);
    expect(text).toContain('Hesper Doyle');
    expect(ladder.repairs.counts.ungrounded).toBe(1);
  });

  it('answers a chunk in two halves when the model aborts on the whole', async () => {
    const half = (prompt: string) =>
      prompt.includes('five winters ago')
        ? '## Events\n- Hesper Doyle told of the warehouse fire on the Lantern Quay.'
        : '## Events\n- The party accepted the commission and went to the Lantern Quay.';
    const model = rung('qwen', (prompt) => {
      const whole = prompt.includes('please sit') && prompt.includes('walk down');
      return whole ? new Error(ABORT) : half(prompt);
    });
    const ladder = createLadder([model]);
    const result = await takeNotes(async () => 'unused', session(), { ladder, known: [] });
    expect(ladder.repairs.counts.split).toBe(1);
    expect(result.notes.join('\n')).toContain('warehouse fire');
    expect(result.notes.join('\n')).toContain('accepted the commission');
  });

  it('is unchanged without a ladder', async () => {
    const calls: string[] = [];
    const result = await takeNotes(async (p) => (calls.push(p), GOOD), session());
    expect(calls.length).toBeGreaterThan(0);
    expect(result.notes.join('\n')).toContain('Hesper Doyle');
  });
  it('asks once more about a name spoken twice that the notes left out, and adds only what the talk supports', async () => {
    const talk = [
      said(
        0,
        'Tamsin Rook runs the docks and has done for years, so everyone pays her something, said the Hollis voice of the dockmaster to the party at the gate.',
      ),
      said(
        1,
        'Ask Tamsin Rook about the ledger because Tamsin Rook keeps every record of every cargo that crossed the quay in the last five winters, and she sells them.',
      ),
      said(
        2,
        'The party agreed to visit the docks in the morning and bring coin, and the guildmaster Hesper Doyle would wait at the hall for their answer until noon.',
      ),
    ];
    const model = rung('qwen', (prompt) =>
      prompt.includes('left out Tamsin Rook')
        ? '## Non-player characters\n- Tamsin Rook: runs the docks and sells cargo records.\n- Elara: a made-up friend.'
        : '## Events\n- The party agreed to visit the docks in the morning.',
    );
    const ladder = createLadder([model]);
    const result = await takeNotes(async () => 'unused', talk, { ladder, known: [] });
    const text = result.notes.join('\n');
    expect(model.calls).toHaveLength(2);
    expect(text).toContain('Tamsin Rook');
    expect(text).not.toContain('Elara');
  });

  it('keeps the first notes when the second look fails', async () => {
    const talk = [
      said(
        0,
        'Tamsin Rook runs the docks and has done for years, so everyone pays her something at the gate on the way into the old quarter of the city today.',
      ),
      said(
        1,
        'Ask Tamsin Rook about the ledger because Tamsin Rook keeps every record of every cargo that crossed the quay in the last five winters, and she sells them.',
      ),
      said(
        2,
        'The party agreed to visit the docks in the morning and bring coin, and the guildmaster Hesper Doyle would wait at the hall for their answer until noon.',
      ),
    ];
    const model = rung('qwen', (prompt) => {
      if (prompt.includes('left out Tamsin Rook')) return new Error('boom');
      return '## Events\n- The party agreed to visit the docks in the morning.';
    });
    const result = await takeNotes(async () => 'unused', talk, {
      ladder: createLadder([model]),
      known: [],
    });
    expect(result.notes.join('\n')).toContain('visit the docks');
  });
});
