import { DM_DELETE_MAX_MINUTES } from '@vtt-chat-app/shared';

export { SUMMARY_LABELS, summaryLabel } from '@vtt-chat-app/shared';

/** Wire shapes of the records API (`/api/campaigns/:id/recordings`). */
export interface RecordingItem {
  id: string;
  startedAt: number;
  stoppedAt: number | null;
  status: string;
  summaries: string[];
  /** The storyteller's title for the session; null before there is a tale, absent from an older server. */
  title?: string | null;
  /** Whether this person has read it (per account, so every device agrees); absent from an older server. */
  read?: boolean;
  /** The DM's view of retention: is the raw audio still on the server? */
  audio?: 'kept' | 'purged' | 'partly' | 'none';
  /** When the server will delete the audio anyway to free disk space (DM only; set once the DM was warned). */
  audioDeletedOn?: number;
}
/** What a session's row leads with: its title when it has one (and then the date beside it), otherwise the date. */
export function sessionHeading(
  item: { title?: string | null },
  date: string,
): { heading: string; date: string | null } {
  return item.title ? { heading: item.title, date } : { heading: date, date: null };
}

export interface SummaryView {
  kind: string;
  subject: string | null;
  visibility: 'members' | 'dm';
  text: string;
  createdAt: number;
  /** A chapter summary: the scene the chapter began in. */
  title?: string;
}
/** A scene the DM started during the recording, shown as a divider among the transcript lines. */
export interface SceneMarker {
  atMs: number;
  kind: 'scene';
  text: string;
}
/** One row of a transcript: a line, or a "Scene: <name>" divider. */
export type TranscriptRow =
  { kind: 'line'; line: Utterance } | { kind: 'scene'; atMs: number; name: string };

/** The lines with the scene markers placed among them by time (a divider comes before the lines at its moment). */
export function transcriptRows(
  lines: readonly Utterance[],
  markers: readonly SceneMarker[] = [],
): TranscriptRow[] {
  const rows = [
    ...markers.map((m) => ({
      at: m.atMs,
      order: 0,
      row: { kind: 'scene', atMs: m.atMs, name: m.text } as TranscriptRow,
    })),
    ...lines.map((line) => ({
      at: line.startMs,
      order: 1,
      row: { kind: 'line', line } as TranscriptRow,
    })),
  ];
  return rows.sort((a, b) => a.at - b.at || a.order - b.order).map((r) => r.row);
}
export interface Utterance {
  /** `{ id, name }` from the server. */
  speaker: { id: string; name: string } | string;
  startMs: number;
  endMs: number;
  text: string;
  /** Typed into the table chat during the recording, not spoken. */
  typed?: boolean;
}
export interface SearchHit {
  recordingId: string;
  source: 'transcript' | 'summary' | 'chat';
  kind?: string;
  speakerName?: string;
  atMs?: number;
  snippet: string;
  /** The session's title and date, and the tab the hit belongs to (absent from an older server). */
  title?: string | null;
  startedAt?: number;
  tab?: 'tale' | 'heroes' | 'story' | 'notes';
}

/** "2 h 05 min", "45 min", "under a minute"; "still going" with no stop time. */
export function durationLabel(startedAt: number, stoppedAt: number | null): string {
  if (stoppedAt === null) return 'still going';
  const minutes = Math.round(Math.max(0, stoppedAt - startedAt) / 60_000);
  if (minutes < 1) return 'under a minute';
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/** Position in a recording as "1:05:09" or "5:09". */
export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};
const decode = (s: string): string => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m] ?? m);

/**
 * Splits a search snippet (HTML-escaped text with `<mark>…</mark>` around the hits) into plain text
 * parts, so it can be shown as React text and never as markup.
 */
export function snippetParts(snippet: string): { text: string; mark: boolean }[] {
  const parts: { text: string; mark: boolean }[] = [];
  const re = /<mark>(.*?)<\/mark>/gs;
  let last = 0;
  for (const m of snippet.matchAll(re)) {
    if (m.index > last) parts.push({ text: decode(snippet.slice(last, m.index)), mark: false });
    parts.push({ text: decode(m[1] ?? ''), mark: true });
    last = m.index + m[0].length;
  }
  if (last < snippet.length) parts.push({ text: decode(snippet.slice(last)), mark: false });
  return parts;
}

/**
 * The search hits this person is shown: the tales and notes only. The transcript (spoken or typed lines) is not
 * searched (decided 2026-12-03): it is a diagnostic view, and a hit in it cannot be opened at its match.
 */
export const shownHits = (hits: readonly SearchHit[]): SearchHit[] =>
  hits.filter((h) => h.source === 'summary');

/**
 * Removes every `marker` that has no partner. A marker opens when the next character is not a space and closes when the
 * previous one is not, as Markdown reads them, so a closer at the very start of a cut (or an opener at the very end) is
 * found even when the counts happen to even out.
 */
function dropStray(text: string, marker: string): string {
  const at: number[] = [];
  for (let i = text.indexOf(marker); i >= 0; i = text.indexOf(marker, i + marker.length))
    at.push(i);
  const keep = new Set<number>();
  const open: number[] = [];
  for (const i of at) {
    const before = text[i - 1];
    const after = text[i + marker.length];
    const canOpen = after !== undefined && !/\s/.test(after);
    const canClose = before !== undefined && !/\s/.test(before);
    if (canClose && open.length > 0) {
      keep.add(open.pop() as number).add(i);
    } else if (canOpen) {
      open.push(i);
    }
  }
  let out = '';
  let last = 0;
  for (const i of at) {
    if (keep.has(i)) continue;
    out += text.slice(last, i);
    last = i + marker.length;
  }
  return out + text.slice(last);
}

/**
 * A search snippet as Markdown to draw, and the words that matched. The server cuts a window out of a longer text, so it
 * can start or end inside bold text, code or a link: any marker left without its partner is dropped (the one nearer
 * the cut), so the snippet never shows a stray `**` and never swallows the words around it.
 */
export function snippetMarkdown(snippet: string): { text: string; marks: string[] } {
  const parts = snippetParts(snippet);
  let text = parts.map((p) => p.text).join('');
  for (const marker of ['**', '__', '~~']) text = dropStray(text, marker);
  if ((text.match(/`/g) ?? []).length % 2 === 1) text = text.replace(/`(?=[^`]*$)|^([^`]*)`/, '$1');
  // Half a link: "](url)" with no "[" before it, or "[text](url" never closed.
  text = text.replace(/^([^[\]]*)\]\([^)]*\)/, '$1').replace(/\[([^\]]*)\]\([^)]*$/, '$1');
  const marks = [...new Set(parts.filter((p) => p.mark).map((p) => p.text))];
  return { text, marks };
}

/** The name to show for an utterance's speaker. */
export const speakerName = (speaker: Utterance['speaker']): string =>
  typeof speaker === 'string' ? speaker : speaker.name;

/**
 * Whether the DM is offered "Delete this session": only with dev builds on (the app's own rule), only for a
 * session that is over and shorter than `DM_DELETE_MAX_MINUTES` (the server's rule). The raw audio is never the
 * DM's to delete: the operator's retention settings and `vtt-admin` do that (Andy, 2026-11-18).
 */
export function canDeleteSession(
  item: Pick<RecordingItem, 'status' | 'startedAt' | 'stoppedAt'>,
  dm: boolean,
  devBuilds: boolean,
): boolean {
  if (!dm || item.stoppedAt === null) return false;
  if (item.status === 'recording' || item.status === 'processing') return false;
  if (item.stoppedAt - item.startedAt < DM_DELETE_MAX_MINUTES * 60_000) return true;
  // A longer session: the button shows only with dev builds on, and the server must be in dev mode too, or it refuses.
  return devBuilds;
}

/** "The audio will be deleted on Fri 13 Nov to free disk space", for the DM; null when not due. */
export function audioDeletionNote(
  item: Pick<RecordingItem, 'audioDeletedOn'>,
  dm: boolean,
  locale?: string,
): string | null {
  if (!dm || item.audioDeletedOn === undefined) return null;
  const day = new Date(item.audioDeletedOn).toLocaleDateString(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return `The server will delete this session's audio on ${day} to free disk space. The transcript and summaries stay.`;
}
