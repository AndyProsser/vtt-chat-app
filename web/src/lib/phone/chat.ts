import { isChatKind, isChatLanguageKey } from '@vtt-chat-app/shared';

import type { ChatLine } from '../../types/phone.js';

/** How many lines the phone keeps in memory; older ones are a scroll-up fetch away. */
export const MAX_LINES = 300;

interface HistoryRow {
  id: string;
  senderId: string | null;
  senderName: string;
  recipientId: string | null;
  text: string;
  at: number;
  kind?: unknown;
  lang?: unknown;
  speaker?: unknown;
  card?: unknown;
}

/** `kind` and `lang` as the phone keeps them: a missing or unknown kind is `chat`; `lang` only rides on `say`. */
export function kindFields(kind: unknown, lang: unknown): Pick<ChatLine, 'kind' | 'lang'> {
  // A `notice` is the server's own line about the table ("Mira joined Cellar"); people cannot send one.
  const k = kind === 'notice' || isChatKind(kind) ? kind : 'chat';
  return k === 'say' && isChatLanguageKey(lang) ? { kind: k, lang: lang as string } : { kind: k };
}

/** The character a DM spoke as (`/npc`), when the line has one. */
const speakerField = (speaker: unknown): Pick<ChatLine, 'speaker'> | Record<string, never> =>
  typeof speaker === 'string' && speaker !== '' ? { speaker } : {};

/** The handout card a whisper carries, when it has a well-formed one. */
export function cardField(raw: unknown): Pick<ChatLine, 'card'> | Record<string, never> {
  const c = raw as {
    handoutId?: unknown;
    title?: unknown;
    kind?: unknown;
    excerpt?: unknown;
  } | null;
  if (!c || typeof c.handoutId !== 'string' || typeof c.title !== 'string') return {};
  const kind = c.kind === 'image' || c.kind === 'map' || c.kind === 'pdf' ? c.kind : 'text';
  return {
    card: {
      handoutId: c.handoutId,
      title: c.title,
      kind,
      excerpt: typeof c.excerpt === 'string' ? c.excerpt : '',
    },
  };
}

/** A row of `GET /api/campaigns/:id/chat`. */
export const lineFromHistory = (m: HistoryRow): ChatLine => ({
  id: m.id,
  at: m.at,
  fromId: m.senderId,
  fromName: m.senderName,
  toId: m.recipientId,
  text: m.text,
  ...kindFields(m.kind, m.lang),
  ...speakerField(m.speaker),
  ...cardField(m.card),
});

interface FrameData {
  id?: unknown;
  at?: unknown;
  text?: unknown;
  from?: { userId?: unknown; name?: unknown } | null;
  to?: { userId?: unknown } | null;
  kind?: unknown;
  lang?: unknown;
  speaker?: unknown;
  card?: unknown;
}

/** The data of a live `chat.message` or `chat.whisper` frame (or an entry of a snapshot's lists). */
export function lineFromFrame(d: unknown): ChatLine | undefined {
  const f = d as FrameData | null;
  if (!f || typeof f.id !== 'string' || typeof f.text !== 'string' || typeof f.at !== 'number') {
    return undefined;
  }
  return {
    id: f.id,
    at: f.at,
    fromId: typeof f.from?.userId === 'string' ? f.from.userId : null,
    fromName: typeof f.from?.name === 'string' ? f.from.name : 'unknown',
    toId: typeof f.to?.userId === 'string' ? f.to.userId : null,
    text: f.text,
    ...kindFields(f.kind, f.lang),
    ...speakerField(f.speaker),
    ...cardField(f.card),
  };
}

/** Adds lines, keeping one copy of each id (a line can arrive from history and live), oldest first. */
export function mergeLines(existing: ChatLine[], incoming: ChatLine[]): ChatLine[] {
  const byId = new Map<string, ChatLine>();
  for (const line of existing) byId.set(line.id, line);
  for (const line of incoming) byId.set(line.id, line);
  const all = [...byId.values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  return all.length > MAX_LINES ? all.slice(all.length - MAX_LINES) : all;
}

/** The other person in a whisper, from `selfId`'s side. */
export const whisperPeer = (line: ChatLine, selfId: string): string | null =>
  line.toId === null ? null : line.fromId === selfId ? line.toId : line.fromId;
