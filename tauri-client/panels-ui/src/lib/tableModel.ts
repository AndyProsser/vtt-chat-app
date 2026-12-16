import { CHAT_LIMIT } from '../consts/index.js';
import { kindOf } from './chatStyle.js';
import type {
  ChatLine,
  WhisperCard,
  Member,
  PartyView,
  RecordingAction,
  RecordingView,
  SyncEvent,
  ClaimedFor,
  ItemType,
  LootSplit,
  Rarity,
  TableCard,
  TableState,
} from '../types/index.js';

export const emptyParties: PartyView = { parties: [], assignments: {}, split: false, aside: null };
export const emptyTable: TableState = {
  members: [],
  chat: [],
  cards: [],
  recording: null,
  parties: emptyParties,
  historyDone: false,
  historyBefore: null,
};

type Obj = Record<string, unknown>;
const asObj = (v: unknown): Obj => (typeof v === 'object' && v !== null ? (v as Obj) : {});

function toLine(raw: unknown): ChatLine | undefined {
  const o = asObj(raw);
  const from = asObj(o.from);
  if (typeof o.id !== 'string' || typeof o.text !== 'string' || typeof from.userId !== 'string') {
    return undefined;
  }
  const to = asObj(o.to);
  return {
    id: o.id,
    from: { userId: from.userId, name: String(from.name ?? '') },
    ...(typeof to.userId === 'string'
      ? { to: { userId: to.userId, name: String(to.name ?? '') } }
      : {}),
    text: o.text,
    at: Number(o.at ?? 0),
    kind: kindOf(o.kind),
    ...(typeof o.lang === 'string' && o.lang !== '' ? { lang: o.lang } : {}),
    ...(typeof o.speaker === 'string' && o.speaker !== '' ? { speaker: o.speaker } : {}),
    ...cardOf(o.card),
  };
}

/** The handout card of a whisper, when it has a well-formed one. */
function cardOf(raw: unknown): { card: WhisperCard } | Record<string, never> {
  const c = asObj(raw);
  if (typeof c.handoutId !== 'string' || typeof c.title !== 'string') return {};
  const kind = ['image', 'map', 'pdf', 'text'].includes(String(c.kind))
    ? (c.kind as WhisperCard['kind'])
    : 'text';
  return {
    card: { handoutId: c.handoutId, title: c.title, kind, excerpt: String(c.excerpt ?? '') },
  };
}

/** A row of `GET /api/campaigns/:id/chat` (older history). */
export interface HistoryRow {
  id: string;
  /** `null` for a character's line, as a player sees it (`/npc`). */
  senderId: string | null;
  senderName: string;
  recipientId: string | null;
  text: string;
  at: number;
  kind?: string | null;
  lang?: string | null;
  speaker?: string | null;
  card?: unknown;
}

/** A history row as a chat line; a whisper's recipient is named from the roster when known. */
export function lineFromHistory(row: HistoryRow, members: Member[] = []): ChatLine {
  const to =
    row.recipientId === null
      ? undefined
      : {
          userId: row.recipientId,
          name: members.find((m) => m.userId === row.recipientId)?.displayName ?? '',
        };
  return {
    id: row.id,
    from: { userId: row.senderId ?? '', name: row.senderName },
    ...(to ? { to } : {}),
    text: row.text,
    at: row.at,
    kind: kindOf(row.kind),
    ...(row.lang ? { lang: row.lang } : {}),
    ...(row.speaker ? { speaker: row.speaker } : {}),
    ...cardOf(row.card),
  };
}

/** Older lines scrolled back into view; `done` when there is nothing further back to load. */
export function addOlder(state: TableState, lines: ChatLine[], done: boolean): TableState {
  const oldest = lines.length ? Math.min(...lines.map((l) => l.at)) : null;
  const historyBefore =
    oldest === null
      ? state.historyBefore
      : Math.min(oldest, state.historyBefore ?? Number.POSITIVE_INFINITY);
  return { ...state, chat: mergeChat(state.chat, lines), historyDone: done, historyBefore };
}

/** Cards rebuilt from the server (`historyCards`): adds the missing ones; a card already here is live, so it stays. */
export function restoreCards(state: TableState, cards: TableCard[]): TableState {
  const have = new Set(state.cards.map((c) => c.id));
  const added = cards.filter((c) => !have.has(c.id));
  return added.length === 0 ? state : { ...state, cards: [...state.cards, ...added] };
}

function toMembers(raw: unknown): Member[] {
  return (Array.isArray(raw) ? raw : []).map((m) => {
    const o = asObj(m);
    return {
      userId: String(o.userId),
      displayName: String(o.displayName ?? ''),
      avatarUrl: typeof o.avatarUrl === 'string' ? o.avatarUrl : null,
      role: o.role === 'dm' ? 'dm' : 'player',
      character: o.character ? (o.character as Member['character']) : null,
      online: o.online === true,
      via: toVia(o.via),
      inVoice: o.inVoice === true,
      muted: o.muted !== false,
      status: toStatus(o.status, o.inVoice === true),
    } satisfies Member;
  });
}

/** Adds lines, keeping one copy per id (a replay and a history fetch can overlap), oldest first. */
/** What a person is connected with, or null when unknown or an older server. */
export function toVia(raw: unknown): 'web' | 'app' | null {
  return raw === 'web' || raw === 'app' ? raw : null;
}

/** A status from the server; one that predates it is online when in voice and offline otherwise. */
export function toStatus(raw: unknown, inVoice: boolean): Member['status'] {
  if (raw === 'online' || raw === 'away' || raw === 'offline') return raw;
  return inVoice ? 'online' : 'offline';
}

export function mergeChat(existing: ChatLine[], incoming: ChatLine[]): ChatLine[] {
  const byId = new Map(existing.map((l) => [l.id, l]));
  for (const line of incoming) byId.set(line.id, line);
  // The server's order: time, then id, so lines sharing a millisecond sort the same everywhere.
  const all = [...byId.values()].sort(
    (a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return all.length > CHAT_LIMIT ? all.slice(all.length - CHAT_LIMIT) : all;
}

function patchMember(state: TableState, userId: string, patch: Partial<Member>): TableState {
  let changed = false;
  const members = state.members.map((m) => {
    if (m.userId !== userId) return m;
    const next = { ...m, ...patch };
    changed = (Object.keys(patch) as (keyof Member)[]).some((k) => m[k] !== next[k]) || changed;
    return next;
  });
  return changed ? { ...state, members } : state;
}

/**
 * Applies one event. Pure, and idempotent where it can be, so replaying the hydration tail over
 * live events never corrupts state. Unknown events leave the state untouched (same reference).
 */
export function applyEvent(state: TableState, event: SyncEvent): TableState {
  const d = asObj(event.d);
  switch (event.t) {
    case 'roster.update':
      return { ...state, members: toMembers(d.members) };
    case 'snapshot': {
      const members = toMembers(d.members);
      const recent = (Array.isArray(d.recentChat) ? d.recentChat : [])
        .map(toLine)
        .filter((l): l is ChatLine => l !== undefined);
      // A snapshot is the whole truth about the table; whispers (not in it) are kept.
      const whispers = state.chat.filter((l) => l.to !== undefined);
      return {
        ...state,
        members,
        chat: mergeChat(whispers, recent),
        historyDone: false,
        historyBefore: recent.length ? Math.min(...recent.map((l) => l.at)) : null,
      };
    }
    case 'chat.message':
    case 'chat.whisper': {
      const line = toLine(d);
      return line ? { ...state, chat: mergeChat(state.chat, [line]) } : state;
    }
    case 'chat.whispers': {
      const lines = (Array.isArray(d.whispers) ? d.whispers : [])
        .map(toLine)
        .filter((l): l is ChatLine => l !== undefined);
      return lines.length ? { ...state, chat: mergeChat(state.chat, lines) } : state;
    }
    case 'loot.dropped':
    case 'loot.redropped':
    case 'loot.claimed':
    case 'loot.removed':
    case 'handout.shown':
    case 'handout.removed':
      return applyCard(state, event.t, d);
    case 'presence.update':
      return patchMember(state, String(d.userId), { online: d.online === true, via: toVia(d.via) });
    case 'audio.update':
      return patchMember(state, String(d.userId), {
        inVoice: d.inVoice === true,
        muted: d.muted !== false,
        status: toStatus(d.status, d.inVoice === true),
      });
    case 'party.state': {
      const parties = (Array.isArray(d.parties) ? d.parties : [])
        .map(asObj)
        .filter((p) => typeof p.id === 'string')
        .map((p) => ({
          id: String(p.id),
          name: String(p.name ?? ''),
          colour: typeof p.colour === 'number' ? p.colour : 0,
        }));
      const assignments: Record<string, string> = {};
      for (const [user, party] of Object.entries(asObj(d.assignments))) {
        if (typeof party === 'string') assignments[user] = party;
      }
      const a = asObj(d.aside);
      const aside =
        typeof a.dmId === 'string' && typeof a.playerId === 'string'
          ? {
              dmId: a.dmId,
              playerId: a.playerId,
              startedAt: typeof a.startedAt === 'number' ? a.startedAt : null,
            }
          : null;
      const next: PartyView = { parties, assignments, split: d.split === true, aside };
      // What changed is told in chat by the server (a stored `notice` line), so it is kept; nothing is made up here.
      return { ...state, parties: next };
    }
    case 'recording.state': {
      const r = asObj(d.recording);
      const next: RecordingView | null =
        typeof r.recordingId === 'string'
          ? {
              recordingId: r.recordingId,
              capturing: r.capturing !== false,
              startedAt: asStart(r.startedAt),
              ...(typeof r.graceSeconds === 'number' ? { graceSeconds: r.graceSeconds } : {}),
              ...processingOf(r.processing),
            }
          : null;
      return sameRecording(state.recording, next) ? state : { ...state, recording: next };
    }
    case 'recording.status': {
      const id = String(d.recordingId ?? '');
      const sameRun = state.recording?.recordingId === id;
      const next: RecordingView | null =
        d.status === 'STOPPED'
          ? null
          : {
              recordingId: id,
              capturing: d.status !== 'PAUSED',
              startedAt: asStart(d.startedAt) ?? (sameRun ? state.recording!.startedAt : null),
              ...(sameRun && state.recording?.graceSeconds !== undefined
                ? { graceSeconds: state.recording.graceSeconds }
                : {}),
              ...(processingOf(d.processing).processing === undefined && sameRun
                ? processingOf(state.recording?.processing)
                : processingOf(d.processing)),
            };
      return sameRecording(state.recording, next) ? state : { ...state, recording: next };
    }
    default:
      return state;
  }
}

/** `{processing}` for a value the server sent (`local` or `offsite`); nothing for an older server or anything else. */
const processingOf = (v: unknown): Pick<RecordingView, 'processing'> =>
  v === 'local' || v === 'offsite' ? { processing: v } : {};

const asStart = (v: unknown): number | null => (typeof v === 'number' && v > 0 ? v : null);

function sameRecording(a: RecordingView | null, b: RecordingView | null): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.recordingId === b.recordingId &&
      a.capturing === b.capturing &&
      a.startedAt === b.startedAt &&
      a.graceSeconds === b.graceSeconds &&
      a.processing === b.processing)
  );
}

/** Whether `selfId` is the DM at this table. The server enforces it; this only hides controls. */
export function isDm(members: Member[], selfId: string | null): boolean {
  return selfId !== null && members.some((m) => m.userId === selfId && m.role === 'dm');
}

/** The buttons that make sense for the current recording state. */
export function recordingActions(recording: RecordingView | null): RecordingAction[] {
  if (!recording) return ['start'];
  return recording.capturing ? ['pause', 'stop'] : ['resume', 'stop'];
}

/** The people one can whisper: everyone but oneself. */
export function whisperTargets(members: Member[], selfId: string | null): Member[] {
  return members.filter((m) => m.userId !== selfId);
}

const lastChatId = (state: TableState): string | null => state.chat.at(-1)?.id ?? null;

function patchCard(cards: TableCard[], id: string, patch: Partial<TableCard>): TableCard[] {
  return cards.map((c) => (c.id === id ? { ...c, ...patch } : c));
}

/** Loot and handout notices. Idempotent: replaying the same events never duplicates or un-claims. */
function applyCard(state: TableState, type: string, d: Obj): TableState {
  const kind = type.startsWith('loot') ? 'loot' : 'handout';
  const rawId = String(kind === 'loot' ? d.itemId : d.handoutId);
  const id = `${kind}:${rawId}`;
  const existing = state.cards.find((c) => c.id === id);
  const removed = type.endsWith('.removed');
  if (removed) {
    return existing && !existing.removed
      ? { ...state, cards: patchCard(state.cards, id, { removed: true }) }
      : state;
  }
  if (type === 'loot.claimed') {
    const claim = {
      claimedBy: typeof d.claimedBy === 'string' ? d.claimedBy : null,
      claimedFor: asClaimedFor(d.claimedFor),
      split: asSplit(d.split),
    };
    if (existing) {
      return existing.claimedBy === claim.claimedBy && existing.claimedFor === claim.claimedFor
        ? state
        : { ...state, cards: patchCard(state.cards, id, claim) };
    }
    // The drop was before this window's tail began: show the claim anyway.
    return { ...state, cards: [...state.cards, { ...newCard(state, id, kind, d), ...claim }] };
  }
  if (type === 'loot.redropped') {
    // The card moves: the old one goes and a fresh one sits at the bottom of the chat, never two of the same item.
    const rest = state.cards.filter((c) => c.id !== id);
    return { ...state, cards: [...rest, newCard(state, id, kind, d)] };
  }
  // Shared again after it was hidden: the old card is gone from the chat, so a fresh one goes at the bottom (never two).
  if (existing?.removed)
    return {
      ...state,
      cards: [...state.cards.filter((c) => c.id !== id), newCard(state, id, kind, d)],
    };
  if (existing) return state;
  return { ...state, cards: [...state.cards, newCard(state, id, kind, d)] };
}

function newCard(state: TableState, id: string, kind: TableCard['kind'], d: Obj): TableCard {
  const title = String(kind === 'loot' ? (d.name ?? 'an item') : (d.title ?? 'a handout'));
  return kind === 'loot'
    ? {
        id,
        kind,
        title,
        quantity: Number(d.quantity ?? 1),
        ...(typeof d.description === 'string' ? { description: d.description } : {}),
        ...(d.kind === 'coin' ? { coin: true } : {}),
        ...(typeof d.itemType === 'string' ? { itemType: d.itemType as ItemType } : {}),
        rarity: typeof d.rarity === 'string' ? (d.rarity as Rarity) : null,
        claimedBy: null,
        after: lastChatId(state),
      }
    : {
        id,
        kind,
        title,
        ...(d.kind === 'image' || d.kind === 'map' || d.kind === 'pdf' || d.kind === 'text'
          ? { handoutKind: d.kind }
          : {}),
        ...(typeof d.excerpt === 'string' ? { excerpt: d.excerpt } : {}),
        ...(typeof d.fileCount === 'number' ? { fileCount: d.fileCount } : {}),
        ...(d.audience === 'all' || d.audience === 'some' ? { audience: d.audience } : {}),
        after: lastChatId(state),
      };
}

const asClaimedFor = (v: unknown): ClaimedFor | null =>
  v === 'self' || v === 'party' || v === 'split' || v === 'assigned' ? v : null;

function asSplit(v: unknown): LootSplit | null {
  const o = asObj(v);
  if (!Array.isArray(o.shares)) return null;
  return {
    shares: o.shares
      .map(asObj)
      .map((s) => ({ userId: String(s.userId), amount: Number(s.amount) })),
    remainder: Number(o.remainder ?? 0),
  };
}
