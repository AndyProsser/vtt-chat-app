import type { GlossaryKind, GlossarySource, GlossaryStatus } from '../consts/gm.js';

/** Where an entry was seen: a session and its 1-based number in the campaign. */
export interface SessionRef {
  recordingId: string;
  number: number;
}

/**
 * A glossary entry as the glossary routes serve it (0.8.0, protocol 6 row 4): the DM's terms and the campaign's memory
 * in one list. DM only at the API. The DM's own words are never changed by the AI: `pendingGist` is a passive
 * suggestion the DM may accept or dismiss, or ignore.
 */
export interface GlossaryEntry {
  id: string;
  term: string;
  kind: GlossaryKind;
  aliases: string[];
  status: GlossaryStatus;
  gist: string;
  source: GlossarySource;
  visibility: 'table' | 'dm';
  /** Meaningful for a quest or a thread. */
  resolved: boolean;
  firstSeen: SessionRef | null;
  lastSeen: SessionRef | null;
  timesSeen: number;
  timesRecalled: number;
  /** One-line facts linking it to other entries (read-only in 0.8; the DM may delete a wrong one). */
  relations: {
    id: string;
    otherId: string;
    otherName: string;
    fact: string;
    lastSeen: SessionRef | null;
    /** Protocol 7: `secret` is a DM-only link (0.9.3). Absent from a server older than 0.9.0. */
    kind?: 'fact' | 'secret';
  }[];
  /** Protocol 7, filled in by 0.9.3: the DM's star. Absent from a server older than 0.9.0. */
  flagged?: boolean;
  /** Protocol 7, filled in by 0.9.3: what has happened to it (dead, lost, ...). Not `status`, which is approval. */
  tags?: string[];
  /** Protocol 7, filled in by 0.9.3: the place this is inside. */
  parentId?: string | null;
  pendingGist: { text: string; recordingId: string | null } | null;
  /**
   * Spellings the memory call heard that are nearly this entry's name (0.8.2): accept one to keep it as another way the
   * entry is said, or dismiss it. Absent from a server older than 0.8.2.
   */
  nameSuggestions?: { id: string; name: string; gist: string; session: SessionRef | null }[];
}
