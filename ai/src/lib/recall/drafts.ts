import { chunkChat, chunkMarkdown, type ChatLine } from './chunk.js';
import type { PassageInput } from './passageStore.js';

/**
 * How each campaign source becomes passages, shared by the bulk job (`indexJob.ts`) and the backend's live writes
 * (`LiveIndex`), so a passage looks the same whichever wrote it. Visibility is decided here, once.
 */
export type Draft = Omit<PassageInput, 'campaignId' | 'embedding' | 'model'>;

const NONE = { recordingId: null, atMs: null, sourceIds: [] as string[] };
const minute = (at: number): string => new Date(at).toISOString().slice(0, 16).replace('T', ' ');

/** A PDF's text, a page at a time (pdftotext puts a form feed between pages), so a result can open it at its page. */
export interface PdfPages {
  mediaId: string;
  pages: string[];
}

/** The pages of `pdftotext`'s output: a form feed ends each one. Blank pages are kept, so numbers stay true. */
export const splitPdfPages = (text: string): string[] => {
  const pages = text.split('\f');
  if (pages.length > 1 && pages[pages.length - 1]!.trim() === '') pages.pop();
  return pages;
};

/** Passages for each page of some PDFs: one or more per page, each knowing its file and page. */
const pdfDrafts = (
  pdfs: PdfPages[],
  fields: (page: number) => Pick<Draft, 'source' | 'ref' | 'label' | 'visibility' | 'audience'>,
): Draft[] =>
  pdfs.flatMap(({ mediaId, pages }) =>
    pages.flatMap((text, i) =>
      chunkMarkdown(text).map((c) => ({
        ...NONE,
        ...fields(i + 1),
        mediaId,
        page: i + 1,
        text: c.text,
      })),
    ),
  );

/** DM Notes (the page itself, then the pages of its PDFs): always the DM's alone. */
export function dmNotesDrafts(body: string, pdfs: PdfPages[] = []): Draft[] {
  return [
    ...chunkMarkdown(body).map((c) => ({
      ...NONE,
      source: 'dm-notes' as const,
      ref: c.heading || null,
      label: `DM Notes${c.heading ? ` · ${c.heading}` : ''}`,
      visibility: 'dm' as const,
      audience: 'dm' as const,
      text: c.text,
    })),
    ...pdfDrafts(pdfs, (page) => ({
      source: 'dm-notes',
      ref: null,
      label: `DM Notes · PDF page ${page}`,
      visibility: 'dm',
      audience: 'dm',
    })),
  ];
}

export interface HandoutLike {
  id: string;
  title: string;
  body: string | null;
  tags: string[];
  /** Shared with the whole party: the table's; otherwise the DM's alone. */
  toParty: boolean;
}

/** A handout's title, text and tags, then the pages of its PDF. */
export function handoutDrafts(h: HandoutLike, pdfs: PdfPages[] = []): Draft[] {
  const tags = h.tags.length ? h.tags.map((t) => `#${t}`).join(' ') : '';
  const text = [h.title, h.body ?? '', tags].filter(Boolean).join('\n\n');
  const visibility = h.toParty ? ('table' as const) : ('dm' as const);
  // Only a handout shared with the whole party is a member's to find; one shared with some players stays the DM's.
  const audience = h.toParty ? ('members' as const) : ('dm' as const);
  return [
    ...chunkMarkdown(text).map((c) => ({
      ...NONE,
      source: 'handout' as const,
      ref: h.id,
      label: h.title,
      visibility,
      audience,
      text: c.text,
    })),
    ...pdfDrafts(pdfs, (page) => ({
      source: 'handout',
      ref: h.id,
      label: `${h.title} · page ${page}`,
      visibility,
      audience,
    })),
  ];
}

/** Table chat, a minute to a passage; `ref` is the minute's first message id (one line alone: its own id). Callers
 *  pass table lines only: never a whisper (and the database refuses one anyway). */
export function chatDrafts(lines: ChatLine[]): Draft[] {
  return chunkChat(lines).map((c) => ({
    ...NONE,
    recordingId: c.recordingId,
    atMs: c.atMs,
    source: 'chat',
    ref: c.ids[0]!,
    label: `Chat · ${minute(c.at)}`,
    visibility: 'table',
    audience: 'dm',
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
    audience: 'dm',
    text: c.text,
  }));
}

/** The kinds of tale a member may read (the DM brief and the scribe's notes are the DM's, and indexed apart). */
export type TaleKind = 'session' | 'chapter' | 'character';

export interface TalePart {
  kind: TaleKind;
  /** Empty for the session's tale, the chapter's number, the character's name. */
  subject: string;
  text: string;
}

/**
 * A session's tales (0.8.2): what the storyteller wrote, which every member may read, so every member may search it.
 * `ref` is `kind:subject`, so a History hit can name the tab to open (and neighbours stay within one tale).
 */
export function taleDrafts(number: number, tales: readonly TalePart[]): Draft[] {
  return tales.flatMap((t) =>
    chunkMarkdown(t.text).map((c) => ({
      ...NONE,
      source: 'tale' as const,
      ref: `${t.kind}:${t.subject}`,
      label: `Session ${number} · ${
        t.kind === 'session' ? 'Tale' : t.kind === 'chapter' ? `Chapter ${t.subject}` : t.subject
      }${c.heading && t.kind === 'session' ? ` · ${c.heading}` : ''}`,
      visibility: 'table' as const,
      audience: 'members' as const,
      text: c.text,
    })),
  );
}
