import type { Passage } from '@vtt-chat-app/ai';

/** One History search hit, before the route adds the session's title, start and tab. */
export interface HistoryHit {
  recordingId: string;
  source: 'transcript' | 'summary' | 'chat';
  kind?: string;
  atMs?: number;
  snippet: string;
}

/**
 * A passage as History search shows it (0.8.2: History reads the same index as Recall). Only what belongs to one
 * session is History's: a handout, DM Notes or lore has no session to open, and neither has a chat line sent outside a
 * recording. A transcript passage is a window of dialogue, so it names no single speaker; it names when it began.
 */
export function historyHit(p: Passage): HistoryHit | undefined {
  if (p.recordingId === null) return undefined;
  const snippet = p.snippet ?? p.text;
  const at = p.atMs === null ? {} : { atMs: p.atMs };
  switch (p.source) {
    case 'transcript':
      return { recordingId: p.recordingId, source: 'transcript', ...at, snippet };
    case 'chat':
      return { recordingId: p.recordingId, source: 'chat', atMs: p.atMs ?? 0, snippet };
    case 'tale':
      // `ref` is `kind:subject` (session:, chapter:2, character:Mira).
      return {
        recordingId: p.recordingId,
        source: 'summary',
        kind: (p.ref ?? 'session:').split(':')[0]!,
        snippet,
      };
    case 'notes':
      return { recordingId: p.recordingId, source: 'summary', kind: 'notes', snippet };
    case 'dm-summary':
      return { recordingId: p.recordingId, source: 'summary', kind: 'dm-only', snippet };
    default:
      return undefined;
  }
}
