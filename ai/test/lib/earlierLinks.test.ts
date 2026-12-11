import { describe, expect, it } from 'vitest';

import {
  buildEarlierLinks,
  EARLIER_LINKS_HEADING,
  firstMention,
  withEarlierLinks,
  type EarlierLinksInput,
} from '../../src/lib/earlierLinks.js';
import type { MemoryEntry } from '../../src/lib/memory.js';

const DAY = 86_400_000;
const NOV_21 = Date.UTC(2026, 10, 21, 19);
const DEC_4 = Date.UTC(2026, 11, 4, 19);

let n = 0;
const entry = (over: Partial<MemoryEntry> = {}): MemoryEntry => ({
  id: `e${++n}`,
  kind: 'npc',
  name: `Person${n}`,
  aliases: [],
  gist: 'Someone met once.',
  firstRecordingId: 'rec-1',
  firstSeen: 1,
  lastSeen: 300,
  timesSeen: 1,
  ...over,
});

const input = (over: Partial<EarlierLinksInput>): EarlierLinksInput => ({
  known: [],
  all: over.known ?? [],
  relations: [],
  relationsBefore: new Set(),
  notes: '',
  recordingId: 'rec-tonight',
  startedAt: new Map([
    ['rec-1', NOV_21],
    ['rec-2', DEC_4],
    ['rec-tonight', DEC_4 + 7 * DAY],
  ]),
  ...over,
});

describe('firstMention', () => {
  it('finds the earliest of a name and its aliases, as whole words only', () => {
    const e = { name: 'Odalys Venn', aliases: ['the ferrywoman'] };
    expect(firstMention('Paid the ferrywoman, then Odalys Venn waved.', e)).toBe(5);
    expect(firstMention('Odalysian lanterns.', { name: 'Odalys', aliases: [] })).toBe(-1);
  });
});

describe('buildEarlierLinks', () => {
  it('is empty when tonight names nothing met before', () => {
    expect(buildEarlierLinks(input({ known: [entry()], notes: 'Nobody known came by.' }))).toBe('');
  });

  it('lists an entry met in an earlier session, when it was first met and what was known of it', () => {
    const odalys = entry({
      name: 'Odalys',
      aliases: ['the ferrywoman'],
      gist: 'Ferried the party across for a jar of pickled onions.',
    });
    const out = buildEarlierLinks(
      input({ known: [odalys], notes: '- The ferrywoman returned and asked for her onions.' }),
    );
    expect(out).toBe(
      `## ${EARLIER_LINKS_HEADING}\n\n- **Odalys** (person, first met 21 Nov): Ferried the party across for a jar of pickled onions.`,
    );
  });

  it('leaves out what this session met first (a reprocess does not call its own entries old)', () => {
    const fresh = entry({ name: 'Mabel Thrupp', firstRecordingId: 'rec-tonight' });
    expect(buildEarlierLinks(input({ known: [fresh], notes: 'Mabel Thrupp again.' }))).toBe('');
  });

  it('says a DM glossary entry came from the glossary, and an unknown recording only that it was met before', () => {
    const glossary = entry({ name: 'Saltmarrow', kind: 'location', firstRecordingId: null });
    const gone = entry({ name: 'Brother Ilm', firstRecordingId: 'rec-deleted' });
    const out = buildEarlierLinks(
      input({ known: [glossary, gone], notes: 'Saltmarrow. Brother Ilm.' }),
    );
    expect(out).toContain('**Saltmarrow** (place, from your glossary)');
    expect(out).toContain('**Brother Ilm** (person, met before)');
  });

  it('puts a return after a gap first, then the rarely seen, then the order of the notes', () => {
    const every = entry({ name: 'Captain Rook', lastSeen: 300, timesSeen: 6 });
    const rare = entry({ name: 'Wes Harlow', lastSeen: 300, timesSeen: 1 });
    const back = entry({ name: 'Tobias Reed', lastSeen: 100, timesSeen: 2 });
    const out = buildEarlierLinks(
      input({
        known: [every, rare, back],
        notes: 'Captain Rook, Wes Harlow and Tobias Reed.',
      }),
    );
    const order = ['Tobias Reed', 'Wes Harlow', 'Captain Rook'].map((x) => out.indexOf(x));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('shows the links, a new one first and marked, and never one to an entry it cannot name', () => {
    const tobias = entry({ name: 'Tobias Reed' });
    const odalys = entry({ name: 'Odalys' });
    const ilm = entry({ name: 'Brother Ilm' });
    const stranger = entry({ name: 'the hooded stranger', firstRecordingId: 'rec-tonight' });
    const out = buildEarlierLinks(
      input({
        known: [tobias, odalys, ilm],
        all: [tobias, odalys, ilm, stranger],
        relations: [
          { fromId: tobias.id, toId: ilm.id, fact: 'was taught by him' },
          { fromId: tobias.id, toId: odalys.id, fact: 'owes her passage money' },
          { fromId: stranger.id, toId: tobias.id, fact: 'asked after him by name' },
          { fromId: tobias.id, toId: 'gone', fact: 'never shown' },
        ],
        relationsBefore: new Set([`${tobias.id}|${ilm.id}`, `${tobias.id}|${odalys.id}`]),
        notes: 'Tobias Reed and Odalys argued.',
      }),
    );
    const tobiasBlock = out.split('\n- ')[1]!;
    expect(tobiasBlock).toContain(
      '  - the hooded stranger → Tobias Reed: asked after him by name (new tonight)',
    );
    expect(tobiasBlock).toContain('  - Tobias Reed → Odalys: owes her passage money');
    expect(tobiasBlock).not.toContain('Brother Ilm');
    expect(out).not.toContain('never shown');
  });

  it('keeps to the most entries asked for', () => {
    const many = Array.from({ length: 12 }, (_, i) => entry({ name: `Villager ${i + 10}` }));
    const out = buildEarlierLinks(
      input({ known: many, notes: many.map((e) => e.name).join(', '), max: 5 }),
    );
    expect(out.split('\n').filter((l) => l.startsWith('- '))).toHaveLength(5);
  });
});

describe('withEarlierLinks', () => {
  const brief = '## Non-player characters\n- Odalys wants her onions.\n\n## Hooks\n- The ferry.';
  const section = `## ${EARLIER_LINKS_HEADING}\n\n- **Odalys** (person, first met 21 Nov)`;

  it('appends the section and leaves the Chronicler’s words exactly as they were', () => {
    expect(withEarlierLinks(brief, section)).toBe(`${brief}\n\n${section}`);
  });

  it('replaces an earlier copy instead of adding a second, wherever it sits', () => {
    const once = withEarlierLinks(brief, section);
    expect(withEarlierLinks(once, section)).toBe(once);
    const middle = `## A\n- a\n\n${section}\n\n## B\n- b`;
    expect(withEarlierLinks(middle, '')).toBe('## A\n- a\n\n## B\n- b');
  });

  it('only takes the old copy out when there is nothing to add', () => {
    expect(withEarlierLinks(`${brief}\n\n${section}`, '')).toBe(brief);
    expect(withEarlierLinks(brief, '')).toBe(brief);
  });
});
