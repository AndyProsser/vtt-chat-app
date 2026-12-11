/**
 * Cross-session links in the DM's brief (0.8.4, Andy 2026-12-11: "it's the DM that will benefit the most"). After a
 * session, the brief gets a "From earlier sessions" section: each person, place or thing tonight's notes name that the
 * campaign met in an earlier session, when it was first met, what memory knew of it before tonight, and how it links to
 * other entries.
 *
 * Built from campaign memory alone, with no model call, so it cannot invent a link, costs nothing on a CPU-only server,
 * and is there even when the Chronicler (a small model) leaves the memory it was given unused. It never touches the
 * Chronicler's own text or the DM's notes: it is appended to the brief, and replaced whole when the job runs again.
 */

import type { MemoryEntry, StoredRelation } from './memory.js';
import { MEMORY_KIND_LABELS } from './memory.js';
import { searchableNames } from './names.js';

export const EARLIER_LINKS_HEADING = 'From earlier sessions';
/** The most entries listed: the callbacks worth a glance before the next session, not the whole memory. */
export const EARLIER_LINKS_MAX = 8;
/** The most links shown with one entry. */
const LINKS_PER_ENTRY = 2;

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Where the notes first name this entry, or -1 when they never do (the same whole-word match as `mentions`). */
export function firstMention(
  text: string,
  entry: { name: string; aliases: readonly string[] },
): number {
  let best = -1;
  for (const n of searchableNames(entry)) {
    const at = text.search(
      new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(n)}(?![\\p{L}\\p{N}])`, 'iu'),
    );
    if (at >= 0 && (best < 0 || at < best)) best = at;
  }
  return best;
}

/** "21 Nov": a session's day, short. UTC, so the server's own time zone never changes it. */
export const shortDate = (ms: number): string =>
  new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();

export interface EarlierLinksInput {
  /** Memory as it was before this session taught it anything: the gists are what earlier sessions knew. */
  known: readonly MemoryEntry[];
  /** Memory now (after this session), so a link to an entry first met tonight still has a name. */
  all: readonly MemoryEntry[];
  /** Every link there is now. */
  relations: readonly StoredRelation[];
  /** `fromId|toId` of the links that existed before this session: any other is new tonight. */
  relationsBefore: ReadonlySet<string>;
  /** Tonight's scribe's notes. */
  notes: string;
  recordingId: string;
  /** When each of the campaign's recordings started, by id. */
  startedAt: ReadonlyMap<string, number>;
  max?: number;
}

/**
 * The "From earlier sessions" section as Markdown (a `##` heading and one bullet per entry), or '' when tonight
 * named nothing met before. Order: what was not seen in the latest session first (a callback after a gap is what a DM
 * forgets), then the less often seen, then the order tonight's notes name them.
 */
export function buildEarlierLinks(input: EarlierLinksInput): string {
  const latest = Math.max(0, ...input.known.map((e) => e.lastSeen));
  const picked = input.known
    .filter((e) => e.firstRecordingId === null || e.firstRecordingId !== input.recordingId)
    .map((e) => ({ e, at: firstMention(input.notes, e) }))
    .filter((x) => x.at >= 0)
    .sort(
      (a, b) =>
        Number(b.e.lastSeen < latest) - Number(a.e.lastSeen < latest) ||
        a.e.timesSeen - b.e.timesSeen ||
        a.at - b.at,
    )
    .slice(0, input.max ?? EARLIER_LINKS_MAX);
  if (picked.length === 0) return '';

  const byId = new Map(input.all.map((e) => [e.id, e]));
  for (const e of input.known) if (!byId.has(e.id)) byId.set(e.id, e);
  const tonight = new Set(picked.map((p) => p.e.id));
  const isNew = (r: StoredRelation) => !input.relationsBefore.has(`${r.fromId}|${r.toId}`);

  const lines = picked.map(({ e }) => {
    const first =
      e.firstRecordingId === null
        ? 'from your glossary'
        : (() => {
            const at = input.startedAt.get(e.firstRecordingId);
            return at === undefined ? 'met before' : `first met ${shortDate(at)}`;
          })();
    const links = input.relations
      .filter(
        (r) => (r.fromId === e.id || r.toId === e.id) && byId.has(r.fromId) && byId.has(r.toId),
      )
      // A link found tonight first, then one to something else named tonight.
      .sort(
        (a, b) =>
          Number(isNew(b)) - Number(isNew(a)) ||
          Number(tonight.has(other(b, e.id))) - Number(tonight.has(other(a, e.id))),
      )
      .slice(0, LINKS_PER_ENTRY)
      .map(
        (r) =>
          `${byId.get(r.fromId)!.name} → ${byId.get(r.toId)!.name}: ${oneLine(r.fact)}${isNew(r) ? ' (new tonight)' : ''}`,
      );
    const gist = oneLine(e.gist);
    return [
      `- **${e.name}** (${MEMORY_KIND_LABELS[e.kind]}, ${first})${gist ? `: ${gist}` : ''}`,
      ...links.map((l) => `  - ${l}`),
    ].join('\n');
  });
  return `## ${EARLIER_LINKS_HEADING}\n\n${lines.join('\n')}`;
}

const other = (r: StoredRelation, id: string): string => (r.fromId === id ? r.toId : r.fromId);

/**
 * The brief with this section in place: any earlier copy of it (a job run again) is taken out first, and the
 * Chronicler's own text is left exactly as it was. An empty section only takes the old one out.
 */
export function withEarlierLinks(brief: string, section: string): string {
  const heading = new RegExp(`^## ${escapeRegex(EARLIER_LINKS_HEADING)}[ \\t]*$`, 'm');
  const at = brief.search(heading);
  let base = brief;
  if (at >= 0) {
    const lineEnd = brief.indexOf('\n', at);
    const rest = lineEnd >= 0 ? brief.slice(lineEnd + 1) : '';
    const next = rest.search(/^## /m);
    base = brief.slice(0, at) + (next >= 0 ? rest.slice(next) : '');
  }
  base = base.trimEnd();
  if (section === '') return base;
  return base === '' ? section : `${base}\n\n${section}`;
}
