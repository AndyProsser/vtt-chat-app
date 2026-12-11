import { describe, expect, it } from 'vitest';

import { UNGROUNDED_SHARE_LIMIT } from '../../../src/consts/index.js';
import {
  extractNames,
  groundNotes,
  stripSentencesNaming,
  ungroundedInTale,
} from '../../../src/lib/quality/grounding.js';
import { emptyNotes } from '../../../src/lib/notes.js';

const opening =
  'Hollis: We are recording. Welcome, everyone, to the first session of the new campaign. You are all level four.';

const invented = () => {
  const n = emptyNotes();
  n.events = ['The party entered the ancient temple.'];
  n.decisions = ['The party chose to investigate the strange noises in the hallway.'];
  n.combat = ['The goblin guard fought the party members.'];
  n.npcs = ['The old wizard named himself Thaddeus.'];
  n.locations = ['The party went to the Temple of Whispers.'];
  n.loot = ['The party found a rusty dagger.'];
  n.quests = ['The party took up the quest to find the lost artifact.'];
  n.secrets = ['The party learned that the temple was built on a grave.'];
  n.moments = ['Kaelen showed bravery by stepping forward to protect the healer.'];
  n.quotes = ['"We must be careful," said Elara.'];
  return n;
};

describe('extractNames', () => {
  it('keeps multi-word names whole and skips sentence-initial common words', () => {
    expect(extractNames('The party went to the Temple of Whispers with Hesper Doyle.')).toEqual([
      'Temple of Whispers',
      'Hesper Doyle',
    ]);
    expect(extractNames('Suddenly, Garrick prayed. Then Elara left.')).toEqual([
      'Garrick',
      'Elara',
    ]);
  });
});

describe('groundNotes', () => {
  it('drops what a model invented from a one-line chunk and reports the share', () => {
    const r = groundNotes(invented(), { text: opening, known: [] });
    const all = r.dropped.join('\n');
    for (const name of ['Thaddeus', 'Temple of Whispers', 'Kaelen', 'Elara'])
      expect(all).toContain(name);
    expect(r.ungroundedShare).toBeGreaterThanOrEqual(UNGROUNDED_SHARE_LIMIT);
    expect(r.notes.npcs).toEqual([]);
  });

  it('keeps names that the transcript holds, including a name the DM made up on the spot', () => {
    const n = emptyNotes();
    n.npcs = [
      'Hesper Doyle: Guildmaster of the Weavers.',
      'Gruk the Unlikely: a made-up tavern bard.',
    ];
    const source = {
      text: 'Hollis: Hesper Doyle is the Guildmaster of the Weavers. Hollis: A bard called Gruk the Unlikely sings.',
      known: [],
    };
    const r = groundNotes(n, source);
    expect(r.notes.npcs).toHaveLength(2);
    expect(r.dropped).toEqual([]);
  });

  it('accepts a name that only the cast or memory holds', () => {
    const n = emptyNotes();
    n.npcs = ['Mister Biscuit: a cat.'];
    const r = groundNotes(n, {
      text: 'Hollis: A grey cat sits on the bar.',
      known: ['Mister Biscuit'],
    });
    expect(r.notes.npcs).toHaveLength(1);
  });

  it('accepts a quote the model tidied, rejects one the table never said', () => {
    const n = emptyNotes();
    n.quotes = [
      '"Sit. Please do not touch the thread." (Hesper)',
      '"We must be careful," said the stranger.',
    ];
    const source = {
      text: 'Hesper: Thank you for coming. Sit. Please do not touch the thread, it is more expensive than you are.',
      known: [],
    };
    const r = groundNotes(n, source);
    expect(r.notes.quotes).toHaveLength(1);
    expect(r.dropped).toHaveLength(1);
  });

  it('keeps ordinary nameless lines that paraphrase the source', () => {
    const n = emptyNotes();
    n.events = ['The party accepted the commission to find the missing ledger.'];
    const r = groundNotes(n, {
      text: 'Dani: We accept the commission. Hesper: Find the ledger that went missing.',
      known: [],
    });
    expect(r.notes.events).toHaveLength(1);
  });
});

describe('tales', () => {
  const notes = 'Hesper Doyle hired the party. Garrick prayed over the top.';
  it('finds names the notes never held', () => {
    expect(
      ungroundedInTale('Elara warned them. Hesper Doyle nodded at Elara.', notes, ['Garrick']),
    ).toEqual(['Elara']);
    expect(ungroundedInTale('Hesper Doyle nodded.', notes, [])).toEqual([]);
  });

  it('does not take an ordinary sentence opener for a name', () => {
    expect(
      ungroundedInTale('Beneath the stairs, Hesper Doyle waited. Together they left.', notes, []),
    ).toEqual([]);
  });

  it('cuts only the sentences that name it', () => {
    expect(stripSentencesNaming('Elara warned them. Hesper nodded. Elara left.', ['Elara'])).toBe(
      'Hesper nodded.',
    );
  });
});

describe('stripSentencesNaming leaves no fragment behind (0.8.3, the 10x run)', () => {
  it('cuts a sentence with a question in brackets whole', () => {
    expect(
      stripSentencesNaming(
        'Bran argued they should split the watch (who goes first?) or check doors (trap or no trap?). The dog barked.',
        ['Bran'],
      ),
    ).toBe('The dog barked.');
  });

  it('keeps the closing mark of an italic quote with its sentence', () => {
    expect(
      stripSentencesNaming('Wes waited. *"Who has the rope, Orla?"* Nobody answered.', ['Orla']),
    ).toBe('Wes waited. Nobody answered.');
  });
});
