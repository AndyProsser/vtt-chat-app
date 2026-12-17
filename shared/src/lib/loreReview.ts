import type { LoreSection } from '../consts/lore.js';
import type { LoreReviewItem } from '../types/lore.js';
import { sectionBounds } from './loreNotes.js';

/**
 * The stages of Lore Import's review (0.9.2), in the order the DM goes through them: from what only the DM sees to what
 * players will. Whispers join with the prepared-whispers shelf.
 */
export type LoreStage = 'notes' | 'memory' | 'handouts' | 'loot';

export const LORE_STAGES: readonly LoreStage[] = ['notes', 'memory', 'handouts', 'loot'];

/** The stage a suggestion is reviewed in, or null for a kind the review does not show yet. */
export function loreStageOf(item: LoreReviewItem): LoreStage | null {
  switch (item.kind) {
    // Which of two sources is right about a section is a decision about the notes.
    case 'notes':
    case 'contradiction':
      return 'notes';
    case 'memory':
      return 'memory';
    case 'handout':
      return 'handouts';
    case 'loot':
      return 'loot';
    default:
      return null;
  }
}

/** The stages that have suggestions, in review order, each with its suggestions in the order given. */
export function loreStages(
  items: readonly LoreReviewItem[],
): { stage: LoreStage; items: LoreReviewItem[] }[] {
  return LORE_STAGES.map((stage) => ({
    stage,
    items: items.filter((item) => loreStageOf(item) === stage),
  })).filter((s) => s.items.length > 0);
}

/** One stretch of the note as the review shows it: text that does not change, or one change Lore Import suggests. */
export type NoteSegment =
  | { kind: 'same'; text: string; lines: number }
  | {
      kind: 'change';
      itemId: string;
      section: LoreSection;
      /** What the note says now and the suggestion replaces; empty when the suggestion only adds. */
      removed: string;
      added: string;
      /** The note has no such section yet: `added` starts with its `##` heading and goes at the end. */
      newSection: boolean;
      outOfDate: boolean;
    };

type NotesItem = Extract<LoreReviewItem, { kind: 'notes' }>;

function blankTrimmed(lines: string[]): string[] {
  let from = 0;
  let to = lines.length;
  while (from < to && lines[from]!.trim() === '') from++;
  while (to > from && lines[to - 1]!.trim() === '') to--;
  return lines.slice(from, to);
}

/**
 * The whole note, in order, with each notes suggestion as one change in its section (Lore Import review, 0.9.2).
 * Unchanged text is never touched: a suggestion that only adds to a section shows the section's own text as unchanged
 * and the addition after it; one that rewrites it shows the old text as removed and the new as added. Other kinds of
 * suggestion are not shown here.
 */
export function noteView(body: string, items: readonly LoreReviewItem[]): NoteSegment[] {
  const lines = body.split('\n');
  const placed: { start: number; keep: number; resume: number; adds: boolean; item: NotesItem }[] =
    [];
  const missing: NotesItem[] = [];
  for (const item of items) {
    if (item.kind !== 'notes') continue;
    const at = sectionBounds(body, item.section);
    if (!at) {
      missing.push(item);
      continue;
    }
    // Where the section's own text ends, not counting the blank lines before the next heading.
    let end = at.end;
    while (end > at.start + 1 && lines[end - 1]!.trim() === '') end--;
    // An addition continues the section on a new line; text that merely starts the same way is a rewrite.
    const before = item.before.trim();
    const after = item.after.trim();
    const adds = before === '' || after === before || after.startsWith(`${before}\n`);
    // An addition keeps the section's text and goes after it; a rewrite keeps only the heading and drops the rest.
    placed.push({
      start: at.start,
      keep: adds ? end : at.start + 1,
      resume: adds ? end : at.end,
      adds,
      item,
    });
  }
  placed.sort((a, b) => a.start - b.start);

  const view: NoteSegment[] = [];
  const same = (from: number, to: number): void => {
    const text = blankTrimmed(lines.slice(from, to));
    if (text.length > 0) view.push({ kind: 'same', text: text.join('\n'), lines: text.length });
  };
  let cursor = 0;
  for (const { keep, resume, adds, item } of placed) {
    const before = item.before.trim();
    const after = item.after.trim();
    same(cursor, keep);
    view.push({
      kind: 'change',
      itemId: item.id,
      section: item.section,
      removed: adds ? '' : before,
      added: adds ? after.slice(before.length).trim() : after,
      newSection: false,
      outOfDate: item.outOfDate,
    });
    cursor = resume;
  }
  same(cursor, lines.length);
  for (const item of missing)
    view.push({
      kind: 'change',
      itemId: item.id,
      section: item.section,
      removed: '',
      added: `## ${item.section}\n${item.after.trim()}`,
      newSection: true,
      outOfDate: item.outOfDate,
    });
  return view;
}
