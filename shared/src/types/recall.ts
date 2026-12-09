import type { GlossaryKind } from '../consts/gm.js';

/**
 * Recall (0.8.0, protocol 6 rows 1–2): the DM's search over everything the campaign holds. Search only: no model
 * writes an answer. DM only at the API. Frozen in docs/tracker/specs/2026-12-04-protocol-6-wire-inventory.md.
 */
export interface RecallResult {
  /** `learning`: indexing or re-embedding; results are by words only meanwhile. */
  state: 'ready' | 'learning';
  /** At most 3 memory cards. */
  entries: RecallEntry[];
  /** At most 10. */
  passages: RecallPassage[];
}

export interface RecallEntry {
  /** A glossary entry id. */
  id: string;
  kind: GlossaryKind;
  name: string;
  gist: string;
  /** Where it was seen, newest first, at most 5. */
  sessions: { recordingId: string; number: number }[];
}

export type RecallSource =
  | 'transcript'
  | 'notes'
  | 'dm-summary'
  | 'dm-notes'
  | 'handout'
  | 'lore'
  | 'chat'
  /** A session's tale, hero or chapter summary (0.8.2). An older app has no place to open it and shows the label. */
  | 'tale';

export interface RecallPassage {
  id: string;
  source: RecallSource;
  /** "Session 12 · 1:14:02", "DM Notes · Places", a handout's title. */
  label: string;
  /** Transcript, notes, the DM brief; `null` for campaign-wide sources. */
  recordingId: string | null;
  /** Offset in the recording (transcript only). */
  atMs: number | null;
  /** Handout id, lore import id, DM Notes heading, first chat message id. */
  ref: string | null;
  /**
   * A PDF's page (0.8.1, an additive field: absent from an older server, ignored by an older app): the PDF's media
   * file id (a DM Notes attachment or a handout's file) and its 1-based page, so the result can open the PDF there.
   */
  mediaId?: string | null;
  page?: number | null;
  /** Matched words wrapped in `<mark>…</mark>`, as History search's snippets are (none for a `meaning` match). */
  snippet: string;
  /** `words`: the passage holds the query's words, listed first. `meaning`: found by meaning alone, listed after. */
  match: 'words' | 'meaning';
}

/** `GET …/recall/passages/:passageId`: a result in its surroundings. */
export interface RecallContext {
  passage: RecallPassage;
  before: string[];
  after: string[];
}

/** Which sessions a search covers: the last few, all, or one recording by id. */
export type RecallSessions = 'last3' | 'last10' | 'all' | (string & {});
