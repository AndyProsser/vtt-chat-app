import { describe, expect, it } from 'vitest';

import {
  plainQuotes,
  splitSentences,
  tidyTaleMarkdown,
} from '../../../src/lib/quality/sentences.js';

describe('splitSentences (0.8.3)', () => {
  it('gives back the text exactly when joined', () => {
    const text = 'One. Two!\n\nThree? *"Four."* Five';
    expect(splitSentences(text).join('')).toBe(text);
  });

  it('keeps a closing emphasis mark and quote with their sentence', () => {
    const parts = splitSentences('He sighed. *"Wait, who is up first?"* Then nothing.');
    expect(parts).toContain('*"Wait, who is up first?"* ');
    expect(parts.some((p) => p.startsWith('*') && !p.startsWith('*"'))).toBe(false);
  });

  it('does not end a sentence inside brackets', () => {
    const parts = splitSentences(
      'They argued over the rope (who had it? nobody) or the doors. Then rain.',
    );
    expect(parts[0]).toBe('They argued over the rope (who had it? nobody) or the doors. ');
  });

  it('does not end a sentence inside a quote that the sentence goes on after', () => {
    // From the VM reprocess (2026-12-11): a cut inside the quote left `disaster"—but Wes's ears twitched` behind.
    const parts = splitSentences(
      'Joss sighed: "Another split? Total disaster"—but Wes\'s ears twitched. Then rain.',
    );
    expect(parts[0]).toBe(
      'Joss sighed: "Another split? Total disaster"—but Wes\'s ears twitched. ',
    );
    expect(splitSentences('“Stop. Now,” she said. Then rain.')[0]).toBe('“Stop. Now,” she said. ');
  });

  it('still ends a sentence at a closing quote, and forgets an unclosed quote at a new paragraph', () => {
    expect(splitSentences('She said "Go." Then left.')).toEqual(['She said "Go." ', 'Then left.']);
    expect(splitSentences('He shouted "Run.\n\nThey ran. Then rain.')).toEqual([
      'He shouted "Run.',
      '\n\n',
      'They ran. ',
      'Then rain.',
    ]);
  });

  it('keeps paragraph breaks as their own pieces, and a decimal inside a sentence', () => {
    expect(splitSentences('Rolled 3.5 damage. Done.\n\nNext.')).toEqual([
      'Rolled 3.5 damage. ',
      'Done.',
      '\n\n',
      'Next.',
    ]);
  });
});

describe('plainQuotes (0.8.3)', () => {
  it('takes the italics or bold off a quoted line', () => {
    expect(plainQuotes('She said *"Traps or trouble,"* and left.')).toBe(
      'She said "Traps or trouble," and left.',
    );
    expect(plainQuotes('**“Face first.”** he said')).toBe('“Face first.” he said');
    expect(plainQuotes('Joss: "*Last time that went badly*," again.')).toBe(
      'Joss: "Last time that went badly," again.',
    );
  });

  it('keeps emphasis inside a quote and emphasis elsewhere', () => {
    expect(plainQuotes('*"Oh, the dice were *evil*,"* he sighed')).toBe(
      '"Oh, the dice were *evil*," he sighed',
    );
    expect(plainQuotes('the *first* time')).toBe('the *first* time');
  });
});

describe('tidyTaleMarkdown (0.8.3)', () => {
  it('drops a stray bullet or bracket left at the start of a paragraph', () => {
    expect(tidyTaleMarkdown('One.\n\n* Mister Biscuit slept.\n\n) or the doors. Two.')).toBe(
      'One.\n\nMister Biscuit slept.\n\nor the doors. Two.',
    );
  });

  it('keeps a paragraph that opens in italics', () => {
    expect(tidyTaleMarkdown('*The rain fell.* They ran.')).toBe('*The rain fell.* They ran.');
  });

  it('takes away emphasis marks a paragraph cannot close, and keeps the words', () => {
    expect(tidyTaleMarkdown('"I said* **whoever** *was holding the rope." Wes *sighed.')).toBe(
      '"I said **whoever** was holding the rope." Wes sighed.',
    );
    expect(tidyTaleMarkdown('A **13 hit. The *first* one.')).toBe('A 13 hit. The *first* one.');
  });

  it('leaves a title heading and a blockquote alone', () => {
    const text = '# The Weeping Anchor\n\n> "Last time that went badly." — Joss\n\nThey went.';
    expect(tidyTaleMarkdown(text)).toBe(text);
  });
});

describe('a moment quoted apart survives the steps after the tale (0.8.4)', () => {
  const tale =
    '# The Banquet\n\nThessaly turned at the door.\n\n> "I wanted the Ledger, and nothing else."\n\nThen he was gone into the rain. Bran shouted after him.\n\n> *"Stop in the name of the Watch!"*';

  it('keeps each quote paragraph whole and in plain marks, and cuts the length around it', async () => {
    const { trimTaleToWords } = await import('../../../src/lib/taleLength.js');
    const { tidyTale } = await import('../../../src/lib/summarise.js');
    const out = tidyTaleMarkdown(plainQuotes(trimTaleToWords(tidyTale(tale), 1000)));
    expect(out).toContain('\n\n> "I wanted the Ledger, and nothing else."\n\n');
    expect(out).toContain('\n\n> "Stop in the name of the Watch!"');
    const cut = trimTaleToWords(tidyTale(tale), 20);
    expect(cut).toContain('> "I wanted the Ledger, and nothing else."');
    expect(cut).not.toContain('Watch');
  });
});
