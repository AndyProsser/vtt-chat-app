import { describe, expect, it } from 'vitest';

import { buildNotesPrompt, buildStoryPrompt } from '../../src/lib/prompts.js';
import { writeFromNotes } from '../../src/lib/summarise.js';

// 0.8.4: table talk kept out of tales. The stress fixture's "Sorry, that was my phone, carry on." reached chapter 1,
// the session tale and Wes's and Dani's tales on the 2026-12-11 reprocess.
const notes = [
  "## Events\n- Hesper Doyle hired the party to find the Tallow Ledger.\n- Wes's phone rang, and the table carried on.",
];

describe('tales without table talk (0.8.4)', () => {
  it('cuts a phone call and the Game Master from a session tale, character tale and chapter tale', async () => {
    const bard = async () =>
      'Hesper Doyle hired the party. A phone rang, and the heroes carried on. Rowan the Game Master grinned. The ledger waited.';
    for (const kind of ['session', 'character', 'chapter'] as const) {
      const result = await writeFromNotes({ scribe: async () => 'unused', bard }, notes, {
        kind,
        context: {
          gameMaster: 'Rowan',
          characterName: 'Wes',
          chapter: { number: 1, of: 2 },
        },
      });
      expect(result.text).toContain('Hesper Doyle hired the party.');
      expect(result.text).not.toMatch(/phone|Rowan|Game Master/);
    }
  });

  it('leaves the Game Master brief alone: the DM may want to know the table stopped', async () => {
    const result = await writeFromNotes(
      {
        scribe: async () => '## Hooks\n- The table paused for a phone call.',
        bard: async () => '',
      },
      notes,
      { kind: 'dm-only' },
    );
    expect(result.text).toContain('phone call');
  });

  it('asks the bard to tell only the story, and the scribe to skip a phone ringing', () => {
    expect(buildStoryPrompt('session', notes, {})).toContain(
      'Tell only the story, inside its world.',
    );
    expect(buildNotesPrompt('[00:01] Wes: hi', 0, 1, {})).toContain('a phone ringing');
  });
});
