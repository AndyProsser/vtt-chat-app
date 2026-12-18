/**
 * What Lore Import asks the model, and how its answer is read. Line-based on purpose: a small local model keeps to one
 * record per line far more reliably than to JSON, and a line that is wrong is dropped without losing the rest.
 */
import {
  isGlossaryKind,
  LORE_SECTIONS,
  parseTemplateLine,
  type GlossaryKind,
  type LoreSection,
  type TemplateLine,
} from '@vtt-chat-app/shared';

export interface FoundEntry {
  entryKind: GlossaryKind;
  name: string;
  aliases: string[];
  gist: string;
  parent: string | null;
  excerpt: string;
}

export interface PieceResult {
  notes: { section: LoreSection; text: string; excerpt: string }[];
  entries: FoundEntry[];
  /** Where a handout starts and ends in the material; the words themselves are cut out of the source. */
  handouts?: { title: string; from: string; to: string }[];
  loot?: { name: string; description: string; quantity: number }[];
}

export function buildPiecePrompt(title: string, piece: string): string {
  return `You are sorting a Dungeon Master's own notes for their tabletop campaign.
Read the material and write down only what it says. Never invent a name, a fact or a detail. Keep the DM's wording where you can.

Answer with one record per line, fields separated by " | ", and nothing else. Four kinds of record:

NOTE | section | one or two sentences for that section | the words in the material it came from
ENTRY | kind | name | other names, comma separated, or - | one sentence about it | the place it is inside, or - | the words in the material it came from
HANDOUT | short title | the first few words of it | the last few words of it
LOOT | name of the thing | what the material says about it, or - | how many

A section is one of: ${LORE_SECTIONS.join(', ')}.
A kind is one of: person, creature, place, group, item, quest, thread, spell, other.
Write an ENTRY for each named person, place, group, creature or item.
Write a HANDOUT only for text written to be handed or read to the players exactly as it stands: a letter, a poster, a riddle, a note one character passes to another. Never write one for the Dungeon Master's own instructions, advice, trackers, checklists, tables, stat blocks, magic items, scene descriptions or glossaries, for a whisper or anything meant for one character or one kind of character, or for anything marked DM-only or secret. A title or a label on its own is not a handout. When unsure, do not write one. Copy the first and the last few words of a handout exactly as the material has them.
Write a LOOT only for treasure or gear the players could be given.
If the material has nothing to sort, answer NONE.

Material, from "${title}":
"""
${piece}
"""`;
}

/**
 * The second, notes-only question, asked of a piece the first answer wrote no NOTE line for. A small model given four
 * kinds of record often skips the notes; asked for nothing else it writes them.
 */
export function buildNotesPrompt(title: string, piece: string): string {
  return `You are reading a Dungeon Master's own notes for their tabletop campaign.
Write down what the material says about the campaign, and nothing you were not told. Never invent a name, a fact or a detail. Keep the DM's wording where you can.

Answer with one record per line, fields separated by " | ", and nothing else:
NOTE | section | one or two sentences for that section | the words in the material it came from

A section is one of: ${LORE_SECTIONS.join(', ')}.
Write between one and six NOTE lines, each about a different thing. If the material has nothing for the notes, answer NONE.

Material, from "${title}":
"""
${piece}
"""`;
}

const orNull = (field: string): string | null => (field === '' || field === '-' ? null : field);

export function parsePieceAnswer(answer: string): PieceResult {
  const out: Required<PieceResult> = { notes: [], entries: [], handouts: [], loot: [] };
  for (const raw of answer.split('\n')) {
    const fields = raw
      .trim()
      .replace(/^[-*]\s+/, '')
      .split('|')
      .map((f) => f.trim());
    const [tag, ...rest] = fields;
    if (tag === 'HANDOUT' && rest.length >= 3) {
      // A small model quotes the words it was asked to copy; the quotes are not in the material.
      const unquoted = (w: string): string => w.replace(/^["'“‘`]+|["'”’`]+$/g, '').trim();
      const [title, rawFrom, rawTo] = rest as [string, string, string];
      const from = unquoted(rawFrom);
      if (title && orNull(from))
        out.handouts.push({ title, from, to: orNull(unquoted(rawTo)) ?? from });
    } else if (tag === 'LOOT' && rest.length >= 3) {
      const [name, description, count] = rest as [string, string, string];
      const quantity = Math.min(100_000, Math.max(1, Math.trunc(Number(count)) || 1));
      if (orNull(name)) out.loot.push({ name, description: orNull(description) ?? '', quantity });
    } else if (tag === 'NOTE' && rest.length >= 3) {
      const section = LORE_SECTIONS.find((s) => s.toLowerCase() === rest[0]!.toLowerCase());
      const text = rest[1]!;
      if (section && text) out.notes.push({ section, text, excerpt: rest.slice(2).join(' | ') });
    } else if (tag === 'ENTRY' && rest.length >= 4) {
      // Small models leave fields out from the middle: first the place it is inside, then the sentence about it. The
      // kind, the name, the other names and the words it came from are where they always are.
      const [kind, name, aliases] = rest as [string, string, string];
      const gist = rest.length >= 5 ? rest[3]! : '';
      const parent = rest.length >= 6 ? rest[4]! : '-';
      if (!orNull(name)) continue;
      const k = kind.toLowerCase();
      out.entries.push({
        entryKind: isGlossaryKind(k) ? k : 'other',
        name,
        aliases: (orNull(aliases) ?? '')
          .split(',')
          .map((a) => a.trim())
          .filter(Boolean),
        gist: orNull(gist) ?? '',
        parent: orNull(parent),
        excerpt: rest.slice(Math.min(rest.length - 1, 5)).join(' | '),
      });
    }
  }
  // Only the kinds this piece had, so an ordinary answer is stored as notes and entries alone.
  return {
    notes: out.notes,
    entries: out.entries,
    ...(out.handouts.length > 0 ? { handouts: out.handouts } : {}),
    ...(out.loot.length > 0 ? { loot: out.loot } : {}),
  };
}

export interface TemplateFound extends TemplateLine {
  line: string;
  section: 'Places' | 'People';
  entryKind: 'place' | 'person';
}

/** A source's template lines (read with no AI: only under `## Places` and `## People`), and the prose left for the model. */
export function splitSource(text: string): { template: TemplateFound[]; rest: string } {
  const template: TemplateFound[] = [];
  const rest: string[] = [];
  let section: 'Places' | 'People' | null = null;
  for (const line of text.split('\n')) {
    const heading = /^#{1,2}\s+(.*)$/.exec(line)?.[1]?.trim();
    if (heading !== undefined) {
      section = heading === 'Places' || heading === 'People' ? heading : null;
      if (LORE_SECTIONS.includes(heading as LoreSection)) continue;
    }
    const parsed = section ? parseTemplateLine(line) : null;
    if (section && parsed)
      template.push({
        line: line.trim(),
        section,
        entryKind: section === 'Places' ? 'place' : 'person',
        ...parsed,
      });
    else rest.push(line);
  }
  return { template, rest: rest.join('\n').trim() };
}
