import type { GlossaryKind } from '../consts/gm.js';
import type { LoreSection } from '../consts/lore.js';

/**
 * Lore Import (0.9.1): the DM's sources, a build that reads them, and the suggestions it leaves for the DM to accept or
 * skip. All of it is DM only.
 */
export type LoreSourceKind = 'text' | 'markdown' | 'paste' | 'docx' | 'pdf' | 'image' | 'audio';
export type LoreSourceStatus = 'reading' | 'ready' | 'no-text' | 'failed';

export interface LoreSource {
  id: string;
  title: string;
  kind: LoreSourceKind;
  status: LoreSourceStatus;
  /** Read by a finished build, as it is now. */
  built: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface LoreBuild {
  id: string;
  status: 'queued' | 'running' | 'failed' | 'done';
  done: number;
  total: number;
}

/** How the latest "Find links" run is going (0.9.6): `added` counts the links it has written. */
export interface LoreLinkRun {
  status: 'queued' | 'running' | 'done' | 'failed';
  done: number;
  total: number;
  added: number;
}

/** A source that has been built and reviewed, kept for a while (0.9.1). Only the archive route returns it. */
export interface LoreArchivedSource {
  id: string;
  title: string;
  kind: LoreSourceKind;
  archivedAt: number;
  /** When the server deletes it, or null when this server keeps archived sources until the DM deletes them. */
  deletesAt: number | null;
}

/** A source as a build lists it: still on the Build screen (`archivedAt` null) or in the archive. */
export interface LoreBuildSource {
  id: string;
  title: string;
  kind: LoreSourceKind;
  archivedAt: number | null;
  deletesAt: number | null;
}

/** One build in the archive's list (0.9.1): when it ran, what it read and how much of it is still to review. */
export interface LoreBuildEntry {
  id: string;
  status: LoreBuild['status'];
  done: number;
  total: number;
  createdAt: number;
  /** Suggestions this build made that the DM has not answered. */
  waiting: number;
  sources: LoreBuildSource[];
}

/** `GET …/lore/archive`: the builds, newest first, and archived sources that no build lists (older than the list). */
export interface LoreArchive {
  builds: LoreBuildEntry[];
  sources: LoreArchivedSource[];
}

export interface LoreOverview {
  sources: LoreSource[];
  build: LoreBuild | null;
  waiting: number;
}

export type LoreItemBody =
  | { kind: 'notes'; section: LoreSection; before: string; after: string; excerpts: string[] }
  | {
      kind: 'memory';
      entryId: string | null;
      name: string;
      entryKind: GlossaryKind;
      aliases: string[];
      gist: string;
      excerpt: string;
    }
  | {
      kind: 'contradiction';
      section: LoreSection;
      about: string;
      options: { text: string; sourceId: string }[];
    }
  | { kind: 'handout'; title: string; body: string | null; pictureSourceId: string | null }
  | { kind: 'loot'; name: string; description: string; quantity: number }
  /** Declared now, produced from 0.9.2: adding a kind to this response later would be a wire change. */
  | { kind: 'whisper'; recipientName: string | null; text: string };

export type LoreReviewItem = LoreItemBody & {
  id: string;
  sources: { id: string; title: string }[];
  /** Notes only: the DM changed the section after the build. Computed when served. */
  outOfDate: boolean;
};

export type LoreAnswer = { answer: 'accept'; pick?: number } | { answer: 'skip' };

/** `lore.state` (protocol 7), to the campaign's DM only: whether there is anything waiting in Lore Import's review. */
export interface LoreStateEvent {
  campaignId: string;
  reviewReady: boolean;
}
