import { describe, expect, it } from 'vitest';

import { LadderExhaustedError, createLadder, type Rung } from '../../../src/lib/quality/ladder.js';
import { takeNotes, writeFromNotes } from '../../../src/lib/summarise.js';
import type { Utterance } from '../../../src/types/index.js';

// Fault drills (0.8.3): the whole notes-and-tale path against models that misbehave the ways real ones have.

const ABORT = 'ollama: prediction aborted, token repeat limit reached';
const said = (n: number, text: string): Utterance => ({
  speaker: { id: 'dm', name: 'Hollis' },
  startMs: n * 20_000,
  endMs: n * 20_000 + 15_000,
  text,
});
const talk = [
  said(
    0,
    'Hesper Doyle says thank you for coming, please sit, and do not touch the thread because it is more expensive than you are, she says to the party at the hall.',
  ),
  said(
    1,
    'Hesper Doyle explains that five winters ago a warehouse on the Lantern Quay burned and eleven people died inside it and she never believed it was an accident at all.',
  ),
  said(
    2,
    'The Tallow Ledger recorded three years of tallow and lamp oil sales and Hesper Doyle offers four hundred gold for the guildmaster commission to find that ledger.',
  ),
];
const NOTES =
  '## Events\n- Hesper Doyle hired the party to find the Tallow Ledger.\n## Non-player characters\n- Hesper Doyle: the guildmaster who offered four hundred gold.';
const TALE = 'Hesper Doyle hired the party to find the Tallow Ledger.';
const TEMPLE =
  '## Events\n- The party entered the ancient temple.\n## Locations\n- The Temple of Whispers.\n## Character moments\n- Kaelen showed bravery.\n## Memorable quotes\n- "Be careful," said Elara.';

const model = (
  name: string,
  answer: (prompt: string, n: number) => string | Error,
): Rung & { calls: number } => {
  const m = {
    model: name,
    calls: 0,
    generate: async (prompt: string) => {
      m.calls += 1;
      const r = answer(prompt, m.calls);
      if (r instanceof Error) throw r;
      return r;
    },
  };
  return m;
};
const healthy = (name = 'llama') => model(name, (p) => (p.includes('scribe') ? NOTES : TALE));

async function wholePath(rungs: Rung[]) {
  const ladder = createLadder(rungs);
  const notes = await takeNotes(async () => 'unused', talk, { ladder, known: [] });
  const tale = await writeFromNotes(async () => 'unused', notes.notes, {
    kind: 'session',
    storyLadder: createLadder(rungs),
    known: [],
  });
  return { notes, tale, ladder };
}

describe('fault drills', () => {
  it('(a) a model that loops forever: the next model finishes the job and the repair is recorded', async () => {
    const bad = model('qwen', () => new Error(ABORT));
    const good = healthy();
    const { notes, tale, ladder } = await wholePath([bad, good]);
    expect(notes.notes.join('\n')).toContain('Hesper Doyle');
    expect(tale.text).toContain('Hesper Doyle');
    expect(ladder.repairs.counts.abort).toBeGreaterThan(0);
    expect(ladder.repairs.models).toContain('llama');
  });

  it('(a) with a single model, it fails cleanly instead of looping', async () => {
    await expect(wholePath([model('qwen', () => new Error(ABORT))])).rejects.toBeInstanceOf(
      LadderExhaustedError,
    );
  });

  it('(b) prose with no headings is refused, and asked again until it reads', async () => {
    const m = model('qwen', (p, n) =>
      p.includes('scribe') && n < 3
        ? 'The party had a lovely evening.'
        : p.includes('scribe')
          ? NOTES
          : TALE,
    );
    const { notes, ladder } = await wholePath([m]);
    expect(notes.notes.join('\n')).toContain('Hesper Doyle');
    expect(ladder.repairs.counts.unreadable).toBeGreaterThan(0);
  });

  it('(c) a model that never answers is skipped for the next one', async () => {
    const stuck = model('qwen', () => new Error('ollama stalled: no output for 120s'));
    const { notes, ladder } = await wholePath([stuck, healthy()]);
    expect(notes.notes.join('\n')).toContain('Hesper Doyle');
    expect(ladder.repairs.counts.stalled).toBeGreaterThan(0);
  });

  it('(d) the temple invention for a one-line chapter never reaches the notes, and no model is asked', async () => {
    const m = model('qwen', () => TEMPLE);
    const result = await takeNotes(
      async () => 'unused',
      [said(0, 'We are recording, welcome everyone.')],
      {
        ladder: createLadder([m]),
        known: [],
      },
    );
    expect(m.calls).toBe(0);
    expect(result.notes.join('\n')).not.toMatch(/Elara|temple|Kaelen/i);
  });

  it('(d) the same invention for a real stretch is cut from the notes, even when every model does it', async () => {
    const m = model('qwen', (p) => (p.includes('scribe') ? `${NOTES}\n${TEMPLE}` : TALE));
    const result = await takeNotes(async () => 'unused', talk, {
      ladder: createLadder([m]),
      known: [],
    });
    expect(result.notes.join('\n')).not.toMatch(/Elara|Temple of Whispers|Kaelen/);
    expect(result.notes.join('\n')).toContain('Hesper Doyle');
  });
});
