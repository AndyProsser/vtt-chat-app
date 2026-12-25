/**
 * Campaign memory (Stage 12 F): what a campaign has already met, kept between sessions. After each session one model
 * call reads that session's notes and the entries already known that the notes mention, and says which entries are new
 * or have changed. Pure functions here; the job (`processRecording`) and the store do the rest.
 *
 * Small on purpose (decided with Andy, 2026-11-20): named entries with a one-line gist, so finding "Gary the Grumpy Gnome"
 * five sessions later works by name or alias, and a CPU-only server only ever puts a few hundred words of it in a prompt.
 */

import { alike, alikeKeys, keyOf, namesOf } from './names.js';

export const MEMORY_KINDS = [
  'npc',
  'creature',
  'location',
  'faction',
  'quest',
  'item',
  'thread',
] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

export const MEMORY_KIND_LABELS: Record<MemoryKind, string> = {
  npc: 'person',
  creature: 'creature',
  location: 'place',
  faction: 'group',
  quest: 'quest',
  item: 'item',
  thread: 'thread',
};

export interface MemoryEntry {
  id: string;
  kind: MemoryKind;
  name: string;
  aliases: string[];
  /** One line: who or what it is, and the last thing that mattered about it. */
  gist: string;
  /** The session that first met it, so a reprocessed session does not read its own entries back as "met before". */
  firstRecordingId: string | null;
  firstSeen: number;
  lastSeen: number;
  timesSeen: number;
  /** The DM wrote or edited it (0.8.0, the glossary): its name, aliases and gist are never changed by the AI. */
  dmOwned?: boolean;
  /**
   * Who may know it (0.8.0). `dm` entries (the DM's own, or learned only from DM-only sources) reach only the DM's
   * brief and a storyteller the DM chose to let secrets slip; never a tale. Absent means `table` (what was said there).
   */
  visibility?: 'table' | 'dm';
  /** How often the DM opened it in Recall (0.8.2): attention the ranking listens to. */
  timesRecalled?: number;
  /** A quest or thread that is over: no longer carried into prompts as open. */
  resolved?: boolean;
  /**
   * For an entry the DM wrote: what this session would have said of it instead (0.8.4). Its own gist is never changed,
   * so the news waits as a suggested update the DM accepts or dismisses (`pending_gist`); before this, a session's news
   * about a DM's entry was lost (the stress run's Hesper Doyle and her fee).
   */
  proposedGist?: string;
}

/** A stored relation between two entries, by entry id. */
export interface StoredRelation {
  fromId: string;
  toId: string;
  fact: string;
  /** Taken from the DM's notes and not yet taught by a session (0.9.6): for the DM's eyes only. */
  fromNotes?: boolean;
}

/** Memory's kinds and the glossary's words for them (0.8.0: memory lives in the glossary). */
export const MEMORY_TO_GLOSSARY_KIND = {
  npc: 'person',
  creature: 'creature',
  location: 'place',
  faction: 'group',
  quest: 'quest',
  item: 'item',
  thread: 'thread',
} as const satisfies Record<MemoryKind, string>;
export const GLOSSARY_TO_MEMORY_KIND: Record<string, MemoryKind | undefined> = Object.fromEntries(
  Object.entries(MEMORY_TO_GLOSSARY_KIND).map(([m, g]) => [g, m as MemoryKind]),
);

/** What the model returns for one entry. */
export interface MemoryUpdate {
  kind: MemoryKind;
  name: string;
  aliases: string[];
  gist: string;
}

/** One line between two entries: "Osric Fennwater" – sold the party a forged map – "Crimson Hand". Names, not ids. */
export interface MemoryRelation {
  from: string;
  to: string;
  fact: string;
}

export const MEMORY_GIST_MAX_WORDS = 25;
/** The most relations one session may add or change. */
export const MEMORY_MAX_RELATIONS = 30;
const RELATION_FACT_MAX_CHARS = 400;
const GIST_MAX_CHARS = 400;
const NAME_MAX_CHARS = 100;
/** The most entries one session may add or change: a session is a few dozen things at the most, and a runaway model is not memory. */
export const MEMORY_MAX_UPDATES = 30;

const words = (text: string): string[] => text.split(/\s+/).filter((w) => w !== '');
/** An entry as one line of a prompt: "Gary the Grumpy Gnome (person; also Gary): sells lanterns in Dunmere." */
export const memoryLine = (e: Pick<MemoryEntry, 'kind' | 'name' | 'aliases' | 'gist'>): string => {
  const also = e.aliases.length > 0 ? `; also ${e.aliases.join(', ')}` : '';
  return `${e.name} (${MEMORY_KIND_LABELS[e.kind]}${also}): ${e.gist}`;
};

/** The prompt that updates memory from one session's notes. */
export function buildMemoryPrompt(
  notes: readonly string[],
  known: readonly MemoryEntry[],
  context: { campaignName?: string | undefined },
): string {
  const campaign = context.campaignName ? ` of the campaign "${context.campaignName}"` : '';
  return [
    `You keep the campaign memory of a tabletop role-playing group${campaign}: a short list of the people, creatures, places, groups, quests and items the party has met, so that later sessions can refer back to them. Read the scribe's notes of this session and say which entries are new or have changed.`,
    [
      'Answer with one entry per line, nothing else, exactly in this form:',
      'kind | name | other names, comma separated (or none) | gist',
      `kind is one of: ${MEMORY_KINDS.join(', ')}. The gist is one short sentence of at most ${MEMORY_GIST_MAX_WORDS} words: who or what it is, and the last thing that mattered about it.`,
      'Rules:',
      '- Only things the notes mention. Never invent. Leave out the player characters themselves, and anything minor that will never come up again (a passing crowd, a meal).',
      '- Keep the name as the notes spell it, and the other names the notes use for it (a title, a nickname).',
      '- For an entry already in the memory (below) that the notes mention again, give it again with its name as it is in the memory and a gist that keeps what was known and adds what is new, if anything is. Leave out an entry the notes do not mention.',
      '- A quest is a task the party took up: when the notes show it done or given up, say so in its gist. A reward or payment someone promised for it belongs in its gist too.',
      '- A thread is an open question or mystery the party is following ("Who is the Crimson Hand?"): give it as an entry of kind thread, and when the notes answer it, say so in its gist.',
      `- After the entries, you may add lines saying how two entries are connected, in this form: relation | from name | to name | fact. The fact is one short sentence ("sold the party a forged map"). Use the names of entries as they are in your answer or in the memory. At most ${MEMORY_MAX_RELATIONS} of them. Only connections the notes state.`,
      `- At most ${MEMORY_MAX_UPDATES} lines. If nothing is worth keeping, answer with the single word NONE.`,
    ].join('\n'),
    known.length > 0
      ? `Already in the memory (the ones the notes may mention):\n${known.map((e) => `- ${memoryLine(e)}`).join('\n')}`
      : 'The memory is empty so far.',
    "The scribe's notes of this session:",
    notes.join('\n\n').trim(),
    'Entries:',
  ].join('\n\n');
}

/** What a model's answer holds: entries, and the lines that connect them. */
export interface MemoryAnswer {
  entries: MemoryUpdate[];
  relations: MemoryRelation[];
}

/**
 * Reads the model's lines. Forgiving about bullets, quoting and a preamble; a line that is neither `kind | name | ... |
 * gist` nor `relation | from | to | fact` is skipped. Returns undefined only when the answer has no entry, no relation
 * and no explicit NONE, which means it was not an answer.
 */
export function parseMemoryAnswer(text: string): MemoryAnswer | undefined {
  const entries: MemoryUpdate[] = [];
  const relations: MemoryRelation[] = [];
  let sawNone = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, '');
    if (/^none\.?$/i.test(line)) {
      sawNone = true;
      continue;
    }
    const cells = line.split('|').map((c) => c.trim().replace(/^["'`*_]+|["'`*_]+$/g, ''));
    if (/^relations?$/i.test(cells[0] ?? '')) {
      const from = cells[1]?.slice(0, NAME_MAX_CHARS) ?? '';
      const to = cells[2]?.slice(0, NAME_MAX_CHARS) ?? '';
      const fact = cells.slice(3).join(' | ').trim().slice(0, RELATION_FACT_MAX_CHARS);
      if (
        from !== '' &&
        to !== '' &&
        fact !== '' &&
        keyOf(from) !== keyOf(to) &&
        relations.length < MEMORY_MAX_RELATIONS
      )
        relations.push({ from, to, fact });
      continue;
    }
    if (cells.length < 4) continue;
    const kind = cells[0]!.toLowerCase().replace(/[^a-z]/g, '');
    const asKind = (MEMORY_KINDS as readonly string[]).includes(kind)
      ? (kind as MemoryKind)
      : kind === 'person' || kind === 'character' || kind === 'npcs'
        ? 'npc'
        : kind === 'place'
          ? 'location'
          : kind === 'group' || kind === 'organisation' || kind === 'organization'
            ? 'faction'
            : kind === 'mystery' || kind === 'plot'
              ? 'thread'
              : undefined;
    const name = cells[1]!.slice(0, NAME_MAX_CHARS);
    // The gist is the last cell; a stray "|" in it would have split it, so take everything after the aliases.
    const gist = cells.slice(3).join(' | ').trim();
    if (!asKind || name === '' || gist === '') continue;
    const aliases = /^(none|n\/a|-)?$/i.test(cells[2]!)
      ? []
      : cells[2]!
          .split(',')
          // "also" is how memoryLine shows other names; a model copying it back is not naming "also Friar Aurelio".
          .map((a) => a.trim().replace(/^also\s+/i, ''))
          .filter((a) => a !== '' && keyOf(a) !== keyOf(name));
    if (entries.length < MEMORY_MAX_UPDATES)
      entries.push({
        kind: asKind,
        name,
        aliases: [...new Set(aliases)].slice(0, 6),
        gist: shortGist(gist),
      });
  }
  return entries.length > 0 || relations.length > 0 || sawNone ? { entries, relations } : undefined;
}

/** The entries alone: what {@link parseMemoryAnswer} reads, without the relations. */
export const parseMemoryUpdate = (text: string): MemoryUpdate[] | undefined =>
  parseMemoryAnswer(text)?.entries;

/**
 * Puts each relation's ends under the names the entries really have (the model may say an alias), and drops one with
 * an end no entry answers to, a relation of an entry to itself, and all but the last fact for the same pair.
 */
export function resolveRelations(
  entries: readonly MemoryEntry[],
  relations: readonly MemoryRelation[],
): MemoryRelation[] {
  const byName = new Map<string, MemoryEntry>();
  for (const e of entries) for (const k of namesOf(e)) byName.set(k, e);
  const out = new Map<string, MemoryRelation>();
  for (const r of relations) {
    const from = byName.get(keyOf(r.from));
    const to = byName.get(keyOf(r.to));
    if (!from || !to || from.id === to.id) continue;
    out.set(`${from.id}|${to.id}`, { from: from.name, to: to.name, fact: r.fact });
  }
  return [...out.values()];
}

/** At most `MEMORY_GIST_MAX_WORDS` words (and 400 characters), cut at a word. */
export function shortGist(text: string): string {
  const w = words(text);
  const cut = w.slice(0, MEMORY_GIST_MAX_WORDS).join(' ');
  return (
    (cut.length > GIST_MAX_CHARS ? cut.slice(0, GIST_MAX_CHARS).replace(/\s+\S*$/, '') : cut) +
    (w.length > MEMORY_GIST_MAX_WORDS ? '…' : '')
  );
}

/**
 * Applies a model's update to what is known: an entry the update names (by name or any alias, whole words, any case) is
 * updated in place, otherwise a new one is made. Returns only the entries that are new or changed, ready for the store to
 * save; `newId` supplies ids so the tests need no randomness.
 */
export const applyMemoryUpdate = (
  known: readonly MemoryEntry[],
  updates: readonly MemoryUpdate[],
  context: { recordingId: string; now: number; newId: () => string },
): MemoryEntry[] => planMemoryUpdate(known, updates, context).changed;

/** A name the model gave that is nearly one already known: held for the DM to accept as an alias, or dismiss. */
export interface MemorySuggestion {
  /** The entry it may be another spelling of. */
  entryId: string;
  name: string;
  kind: MemoryKind;
  aliases: string[];
  gist: string;
}

/**
 * {@link applyMemoryUpdate}, and the near-miss names it set aside: an update whose name is no known name but nearly one
 * (by the shared matcher) makes no new entry and no change; it becomes a suggestion, once per entry and spelling.
 */
export function planMemoryUpdate(
  known: readonly MemoryEntry[],
  updates: readonly MemoryUpdate[],
  context: { recordingId: string; now: number; newId: () => string },
): { changed: MemoryEntry[]; suggestions: MemorySuggestion[] } {
  const byName = new Map<string, MemoryEntry>();
  for (const e of known) for (const k of namesOf(e)) byName.set(k, e);
  const touched = new Map<string, MemoryEntry>();
  const suggestions = new Map<string, MemorySuggestion>();
  for (const u of updates) {
    const match = namesOf(u)
      .map((k) => byName.get(k))
      .find((e) => e !== undefined);
    if (!match) {
      const near = known.find((e) =>
        [e.name, ...e.aliases].some((n) => [u.name, ...u.aliases].some((m) => alike(n, m))),
      );
      if (near) {
        const key = `${near.id}|${keyOf(u.name)}`;
        if (!suggestions.has(key))
          suggestions.set(key, {
            entryId: near.id,
            name: u.name,
            kind: u.kind,
            aliases: u.aliases,
            gist: u.gist,
          });
        continue;
      }
    }
    const base: MemoryEntry = match
      ? (touched.get(match.id) ?? match)
      : {
          id: context.newId(),
          kind: u.kind,
          name: u.name,
          aliases: [],
          gist: u.gist,
          firstRecordingId: context.recordingId,
          firstSeen: context.now,
          lastSeen: context.now,
          timesSeen: 0,
        };
    const aliases = [
      ...new Set([
        ...base.aliases,
        ...u.aliases,
        ...(match && keyOf(match.name) !== keyOf(u.name) ? [u.name] : []),
      ]),
    ]
      .filter((a) => keyOf(a) !== keyOf(base.name))
      .slice(0, 8);
    // A second line for the same entry in one answer counts once for this session.
    const first = !touched.has(base.id);
    // The DM's own words are never changed (Andy, 2026-12-05): only when and how often it was seen.
    const proposed =
      base.dmOwned && u.gist.trim() !== '' && keyOf(u.gist) !== keyOf(base.gist)
        ? u.gist
        : undefined;
    const next: MemoryEntry = {
      ...base,
      aliases: base.dmOwned ? base.aliases : aliases,
      gist: base.dmOwned ? base.gist : u.gist,
      lastSeen: context.now,
      timesSeen: first ? base.timesSeen + 1 : base.timesSeen,
      ...(proposed ? { proposedGist: proposed } : {}),
    };
    touched.set(next.id, next);
    for (const k of namesOf(next)) byName.set(k, next);
  }
  return { changed: [...touched.values()], suggestions: [...suggestions.values()] };
}

const HEADING = /^#{1,6}\s/;

/**
 * Halves one chapter's notes at a line. The second half keeps the section heading it was cut from, so "Fennick Roe: a
 * dockhand" is still read as a person, not as an event. Undefined when there is only one line to give.
 */
function halveNote(note: string): [string, string] | undefined {
  const lines = note.split('\n').filter((l) => l.trim() !== '');
  // Only content lines count: a heading and one line under it cannot be made smaller.
  const content = lines.filter((l) => !HEADING.test(l)).length;
  if (content < 2) return undefined;
  let seen = 0;
  let mid = 0;
  while (seen < Math.ceil(content / 2)) if (!HEADING.test(lines[mid++]!)) seen++;
  const first = lines.slice(0, mid);
  const second = lines.slice(mid);
  const heading = [...first].reverse().find((l) => HEADING.test(l));
  if (heading && !HEADING.test(second[0]!)) second.unshift(heading);
  return [first.join('\n'), second.join('\n')];
}

/**
 * The memory step's notes in batches small enough for the model's window (0.8.3: a 23,000-word session's notes
 * overflowed an 8k window, and the session taught memory nothing). Chapters stay in order and are packed as many to a
 * batch as fit; a chapter too big on its own is cut at its lines. A single line that still does not fit is sent as it
 * is: the model may manage it, and losing it silently would be worse.
 */
export function packMemoryBatches(
  notes: readonly string[],
  fits: (batch: readonly string[]) => boolean,
): string[][] {
  const pieces: string[] = [];
  const cut = (note: string): void => {
    const halves = fits([note]) ? undefined : halveNote(note);
    if (!halves) pieces.push(note);
    else halves.forEach(cut);
  };
  for (const n of notes) if (n.trim() !== '') cut(n);
  const batches: string[][] = [];
  let current: string[] = [];
  for (const p of pieces) {
    if (current.length > 0 && !fits([...current, p])) {
      batches.push(current);
      current = [];
    }
    current.push(p);
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

/**
 * Halves a batch the model refused as too long: by chapters when it has several, else at the lines of its one chapter.
 * Undefined when it is a single line and cannot be made smaller.
 */
export function splitMemoryBatch(batch: readonly string[]): [string[], string[]] | undefined {
  if (batch.length > 1) {
    const mid = Math.ceil(batch.length / 2);
    return [batch.slice(0, mid), batch.slice(mid)];
  }
  const halves = batch[0] === undefined ? undefined : halveNote(batch[0]);
  return halves ? [[halves[0]], [halves[1]]] : undefined;
}

/**
 * Entries that are probably one thing under two spellings (0.8.3): a misheard name that became its own entry ("Ser
 * Alaric Pen Hollow" beside "Ser Alaric Penhallow"). The per-session check only compares a *new* name with the entries;
 * this compares the entries with each other, after every session, so a duplicate made once is caught later. No model
 * call. Each pair becomes one suggestion on the entry to keep (the DM's own, else the one seen more often, else the
 * older), naming the other; the DM accepts it to fold that entry in, or dismisses it for good. An entry the DM wrote is
 * never the one folded away, and two of them are left alone.
 */
/**
 * The suggestion that folds one of two entries into the other: kept is the DM's own, else the one seen more often, else
 * the older. Undefined when both are the DM's (never folded either way).
 */
export function foldSuggestion(a: MemoryEntry, b: MemoryEntry): MemorySuggestion | undefined {
  if (a.dmOwned && b.dmOwned) return undefined;
  const aFirst =
    !!a.dmOwned !== !!b.dmOwned
      ? !!a.dmOwned
      : a.timesSeen !== b.timesSeen
        ? a.timesSeen > b.timesSeen
        : a.firstSeen !== b.firstSeen
          ? a.firstSeen < b.firstSeen
          : a.name <= b.name;
  const [keep, fold] = aFirst ? [a, b] : [b, a];
  return {
    entryId: keep.id,
    name: fold.name,
    kind: fold.kind,
    aliases: fold.aliases,
    gist: fold.gist,
  };
}

export function findDuplicateEntries(entries: readonly MemoryEntry[]): MemorySuggestion[] {
  const unique = [...new Map(entries.map((e) => [e.id, e])).values()];
  // Each entry's names as keys, once: the sweep compares every pair, so this is most of its cost.
  const keys = unique.map((e) => [e.name, ...e.aliases].map(keyOf).filter((k) => k !== ''));
  const out: MemorySuggestion[] = [];
  for (let i = 0; i < unique.length; i++)
    for (let j = i + 1; j < unique.length; j++) {
      const a = unique[i]!;
      const b = unique[j]!;
      if (a.kind !== b.kind) continue;
      const alike = keys[i]!.some((x) => keys[j]!.some((y) => x === y || alikeKeys(x, y)));
      const suggestion = alike ? foldSuggestion(a, b) : undefined;
      if (suggestion) out.push(suggestion);
    }
  return out;
}
