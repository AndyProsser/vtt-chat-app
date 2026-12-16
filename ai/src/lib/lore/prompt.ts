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
}

export function buildPiecePrompt(title: string, piece: string): string {
  return `You are sorting a Dungeon Master's own notes for their tabletop campaign.
Read the material and write down only what it says. Never invent a name, a fact or a detail. Keep the DM's wording where you can.

Answer with one record per line, fields separated by " | ", and nothing else. Two kinds of record:

NOTE | section | one or two sentences for that section | the words in the material it came from
ENTRY | kind | name | other names, comma separated, or - | one sentence about it | the place it is inside, or - | the words in the material it came from

A section is one of: ${LORE_SECTIONS.join(', ')}.
A kind is one of: person, creature, place, group, item, quest, thread, spell, other.
Write an ENTRY for each named person, place, group, creature or item. If the material has nothing to sort, answer NONE.

Material, from "${title}":
"""
${piece}
"""`;
}

const orNull = (field: string): string | null => (field === '' || field === '-' ? null : field);

export function parsePieceAnswer(answer: string): PieceResult {
  const out: PieceResult = { notes: [], entries: [] };
  for (const raw of answer.split('\n')) {
    const fields = raw
      .trim()
      .replace(/^[-*]\s+/, '')
      .split('|')
      .map((f) => f.trim());
    const [tag, ...rest] = fields;
    if (tag === 'NOTE' && rest.length >= 3) {
      const section = LORE_SECTIONS.find((s) => s.toLowerCase() === rest[0]!.toLowerCase());
      const text = rest[1]!;
      if (section && text) out.notes.push({ section, text, excerpt: rest.slice(2).join(' | ') });
    } else if (tag === 'ENTRY' && rest.length >= 6) {
      const [kind, name, aliases, gist, parent] = rest as [string, string, string, string, string];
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
        excerpt: rest.slice(5).join(' | '),
      });
    }
  }
  return out;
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
