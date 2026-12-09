import { memoryLine, type MemoryEntry, type StoredRelation } from './memory.js';
import { mentions } from './names.js';

/**
 * The ranked package (0.8.2): the few entries worth putting in front of a model, cut to a word budget, so what an AI
 * call costs does not grow with a campaign. One function builds it for the tale, the brief and the memory call;
 * the caller decides which entries a role may know (the bard is given table entries only).
 */
export type PackageRole = 'tale' | 'brief' | 'update';

/** Words of memory each role may be given. */
export const PACKAGE_WORD_BUDGET: Record<PackageRole, number> = {
  tale: 250,
  brief: 400,
  update: 600,
};

/** An entry scoring under this is left out however much room there is: the package does not pad. */
export const PACKAGE_MIN_SCORE = 2.5;
/** The most relations shown with one entry. */
const RELATIONS_PER_ENTRY = 2;

const RECENCY_WEIGHT = 3;
const SEEN_WEIGHT = 0.4;
const SEEN_CAP = 5;
const RECALLED_WEIGHT = 1;
const RECALLED_CAP = 5;
const MENTIONED_BONUS = 6;
const OPEN_BONUS = 2;

/**
 * How much an entry matters now: recency (sessions since it was last seen, decaying), how often it was seen (capped),
 * how often the DM opened it in Recall (their attention, capped), a strong bonus for being named in tonight's notes, and
 * one for a quest or thread still open.
 */
export function scoreEntry(
  e: MemoryEntry,
  context: { sessionsAgo: number; mentioned: boolean },
): number {
  const open = (e.kind === 'quest' || e.kind === 'thread') && !e.resolved;
  return (
    RECENCY_WEIGHT / (1 + context.sessionsAgo) +
    Math.min(e.timesSeen, SEEN_CAP) * SEEN_WEIGHT +
    Math.min(e.timesRecalled ?? 0, RECALLED_CAP) * RECALLED_WEIGHT +
    (context.mentioned ? MENTIONED_BONUS : 0) +
    (open ? OPEN_BONUS : 0)
  );
}

const wordCount = (s: string): number => s.split(/\s+/).filter((w) => w !== '').length;

export interface MemoryPackage {
  /** The entries chosen, best first. */
  entries: MemoryEntry[];
  /** One prompt line each, relations included. */
  lines: string[];
  words: number;
}

export function buildMemoryPackage(input: {
  /** Every entry this role may know. */
  entries: readonly MemoryEntry[];
  relations: readonly StoredRelation[];
  /** Tonight's notes: an entry they name is the strongest signal. */
  notes: string;
  role: PackageRole;
  budgetWords?: number;
  /** A session's own first-met entries (a reprocess) are not "met before". */
  excludeFirstRecording?: string;
}): MemoryPackage {
  const pool = input.entries.filter(
    (e) => e.firstRecordingId === null || e.firstRecordingId !== input.excludeFirstRecording,
  );
  // A session is one distinct "last seen" among the entries: each processed session stamps its own.
  const sessions = [...new Set(input.entries.map((e) => e.lastSeen))].sort((a, b) => b - a);
  const ranked = pool
    .map((e) => ({
      e,
      score: scoreEntry(e, {
        sessionsAgo: sessions.indexOf(e.lastSeen),
        mentioned: mentions(input.notes, e),
      }),
    }))
    .filter((r) => r.score >= PACKAGE_MIN_SCORE)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.e.timesSeen - a.e.timesSeen ||
        b.e.lastSeen - a.e.lastSeen ||
        a.e.name.localeCompare(b.e.name),
    );

  const byId = new Map(input.entries.map((e) => [e.id, e]));
  const chosen = new Set(ranked.map((r) => r.e.id));
  const budget = input.budgetWords ?? PACKAGE_WORD_BUDGET[input.role];
  const out: MemoryPackage = { entries: [], lines: [], words: 0 };
  for (const { e } of ranked) {
    // Relations to an entry this role may not know are never shown; ones to another chosen entry come first.
    const connections = input.relations
      .filter(
        (r) => (r.fromId === e.id || r.toId === e.id) && byId.has(r.fromId) && byId.has(r.toId),
      )
      .sort((a, b) => Number(chosen.has(otherEnd(b, e.id))) - Number(chosen.has(otherEnd(a, e.id))))
      .slice(0, RELATIONS_PER_ENTRY)
      .map((r) => `${byId.get(r.fromId)!.name} → ${byId.get(r.toId)!.name}: ${r.fact}`);
    const line =
      memoryLine(e) + (connections.length > 0 ? ` Connections: ${connections.join('; ')}.` : '');
    const words = wordCount(line);
    if (out.words + words > budget) continue;
    out.entries.push(e);
    out.lines.push(line);
    out.words += words;
  }
  return out;
}

const otherEnd = (r: StoredRelation, id: string): string => (r.fromId === id ? r.toId : r.fromId);
