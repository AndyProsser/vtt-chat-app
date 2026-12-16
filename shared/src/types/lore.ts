import type { GlossaryKind } from '../consts/gm.js';

/**
 * Lore import (0.8.0 routes, protocol 6 row 5; the pipeline is 0.8.3). DM only. Confident proposals are applied at once;
 * `proposals` lists only the unsure ones for the DM to tick (key rule 1, Andy 2026-12-05). Nothing is lost if the DM
 * never looks.
 */
export type LoreStatus = 'queued' | 'transcribing' | 'extracting' | 'ready' | 'failed' | 'applied';

export interface LoreImport {
  id: string;
  title: string;
  kind: 'text' | 'audio';
  status: LoreStatus;
  createdAt: number;
  appliedAt: number | null;
}

export interface LoreProposal {
  tempId: string;
  kind: GlossaryKind;
  name: string;
  aliases: string[];
  gist: string;
  relations: { otherName: string; fact: string }[];
  action: 'new' | 'merge';
  mergeIntoId: string | null;
  /** The passage it came from. */
  excerpt: string;
}

/** `lore.state` (protocol 7), to the campaign's DM only: whether there is anything waiting in Lore Import's review. */
export interface LoreStateEvent {
  campaignId: string;
  reviewReady: boolean;
}
