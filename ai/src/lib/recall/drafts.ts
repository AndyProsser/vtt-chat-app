import { chunkChat, chunkMarkdown, type ChatLine } from './chunk.js';
import type { PassageInput } from './passageStore.js';

/**
 * How each campaign source becomes passages, shared by the bulk job (`indexJob.ts`) and the backend's live writes
 * (`LiveIndex`), so a passage looks the same whichever wrote it. Visibility is decided here, once.
 */
export type Draft = Omit<PassageInput, 'campaignId' | 'embedding' | 'model'>;

const NONE = { recordingId: null, atMs: null, sourceIds: [] as string[] };
const minute = (at: number): string => new Date(at).toISOString().slice(0, 16).replace('T', ' ');

/** DM Notes (and the text of their PDFs): always the DM's alone. */
export function dmNotesDrafts(body: string, pdfText = ''): Draft[] {
  return chunkMarkdown([body, pdfText].filter(Boolean).join('\n\n')).map((c) => ({
    ...NONE,
    source: 'dm-notes',
    ref: c.heading || null,
    label: `DM Notes${c.heading ? ` · ${c.heading}` : ''}`,
    visibility: 'dm',
    text: c.text,
  }));
}

export interface HandoutLike {
  id: string;
  title: string;
  body: string | null;
  tags: string[];
  /** Shared with the whole party: the table's; otherwise the DM's alone. */
  toParty: boolean;
}

/** A handout's title, text, PDF text and tags. */
export function handoutDrafts(h: HandoutLike, pdfText = ''): Draft[] {
  const tags = h.tags.length ? h.tags.map((t) => `#${t}`).join(' ') : '';
  const text = [h.title, h.body ?? '', pdfText, tags].filter(Boolean).join('\n\n');
  return chunkMarkdown(text).map((c) => ({
    ...NONE,
    source: 'handout',
    ref: h.id,
    label: h.title,
    visibility: h.toParty ? 'table' : 'dm',
    text: c.text,
  }));
}

/** Table chat, a minute to a passage; `ref` is the minute's first message id (one line alone: its own id). Callers
 *  pass table lines only: never a whisper (and the database refuses one anyway). */
export function chatDrafts(lines: ChatLine[]): Draft[] {
  return chunkChat(lines).map((c) => ({
    ...NONE,
    source: 'chat',
    ref: c.ids[0]!,
    label: `Chat · ${minute(c.at)}`,
    visibility: 'table',
    sourceIds: c.ids,
    text: c.text,
  }));
}

/** What an entry's embedding is made from, for Recall's cards. */
export const termText = (t: { term: string; aliases: string[]; gist: string }): string =>
  [t.term, ...t.aliases, t.gist].filter(Boolean).join('; ');

/** An applied lore import's text (0.8.0, row 5): the DM's own background, DM-only. */
export function loreDrafts(importId: string, title: string, text: string): Draft[] {
  return chunkMarkdown(text).map((c) => ({
    ...NONE,
    source: 'lore',
    ref: importId,
    label: `Lore · ${title}${c.heading ? ` · ${c.heading}` : ''}`,
    visibility: 'dm',
    text: c.text,
  }));
}
