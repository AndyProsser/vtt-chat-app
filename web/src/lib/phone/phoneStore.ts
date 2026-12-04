import {
  ACTIVITY_LEVELS,
  DEFAULT_ACTIVITY_LEVEL,
  bumpActivity,
  describePartyChange,
  type ActivityKind,
  type ActivityLevel,
  type PartyStateLike,
  type TableActivity,
} from '@vtt-chat-app/shared';
import { create } from 'zustand';

import type { CampaignItem, ChatLine, LiveState, Member } from '../../types/phone.js';
import { lineFromFrame, mergeLines } from './chat.js';
import { ERROR_FRAME_MESSAGES } from './compose.js';
import { applyJoinRequestFrame, type Decided, parseDecided } from './joinRequests.js';
import { applyPresenceFrame } from './presence.js';

/** A line about the table itself in the chat ("Mira joined Cellar"); `after` is the chat line it follows. */
export interface TableNotice {
  id: string;
  text: string;
  after: string | null;
}

const LEVEL_KEY = 'vtt.activityLevel';

/** What other tables show: kept in this browser, like the desktop keeps its own. */
export function readActivityLevel(): ActivityLevel {
  try {
    const v = localStorage.getItem(LEVEL_KEY);
    return ACTIVITY_LEVELS.find((l) => l === v) ?? DEFAULT_ACTIVITY_LEVEL;
  } catch {
    return DEFAULT_ACTIVITY_LEVEL;
  }
}

export type Tab = 'chat' | 'sessions' | 'handouts' | 'inventory' | 'history';

interface PhoneState {
  /** The server accepted this browser's session cookie (the cookie itself is never visible to script). */
  authed: boolean;
  userId: string | undefined;
  campaigns: CampaignItem[];
  /** What happened on each table since it was last read (the server's counts, moved by `table.activity`). */
  activity: Record<string, TableActivity>;
  /** What other tables show: none, own (whispers to you) or default (all chat). */
  level: ActivityLevel;
  campaignId: string | undefined;
  tab: Tab;
  /** A handout to open straight away when the Handouts tab shows (set by tapping its card in the chat). */
  handoutFocus: string | undefined;
  members: Member[];
  lines: ChatLine[];
  /** The voice groups and any private talk, as the server last said (the web shows them; it has no voice of its own). */
  parties: PartyStateLike;
  partiesSeen: boolean;
  notices: TableNotice[];
  live: LiveState;
  /** Chat lines that arrived while the Chat tab was not showing. */
  unread: number;
  /** The server refused the last line's kind or language; the composer shows it under the box. */
  chatError: string | undefined;
  /** The DM's open join-request ids for the current campaign (empty for a player). */
  joinPending: readonly string[];
  /** The latest answer to a request this person made, until they dismiss the banner. */
  decision: Decided | undefined;
  /** Bumped when a live frame says the handouts / sessions changed; the tabs read their list again. */
  handoutsRev: number;
  sessionsRev: number;
  /** Bumped when this person changes a session's read mark, so the History tab's count is read again. */
  readsRev: number;
  bumpReads: () => void;
  /** Bumped when a live `loot.*` frame arrives; the Loot tab reads its list again. */
  lootRev: number;
  /** Bumped when the DM changed the campaign's name, description or storyteller; the campaign list is read again. */
  campaignRev: number;

  signedIn(userId: string | undefined): void;
  signedOut(): void;
  setCampaigns(campaigns: CampaignItem[]): void;
  setLevel(level: ActivityLevel): void;
  /** The table is being read: everything on it is seen. */
  clearActivity(campaignId: string): void;
  pickCampaign(id: string | undefined): void;
  setTab(tab: Tab): void;
  /** Open this handout in the Handouts tab; Back there returns to the chat. */
  openHandout(id: string): void;
  clearHandoutFocus(): void;
  setLive(live: LiveState): void;
  setJoinPending(ids: readonly string[]): void;
  dismissDecision(): void;
  clearChatError(): void;
  addLines(lines: ChatLine[]): void;
  /** One frame from the live stream. */
  onFrame(type: string, data: unknown): void;
}

const FRESH = {
  members: [],
  lines: [],
  parties: { parties: [], assignments: {}, aside: null } as PartyStateLike,
  partiesSeen: false,
  notices: [] as TableNotice[],
  unread: 0,
  chatError: undefined,
  joinPending: [] as readonly string[],
  live: 'offline' as LiveState,
};

export const usePhoneStore = create<PhoneState>((set, get) => ({
  authed: false,
  userId: undefined,
  campaigns: [],
  activity: {},
  level: readActivityLevel(),
  campaignId: undefined,
  tab: 'chat',
  handoutFocus: undefined,
  decision: undefined,
  handoutsRev: 0,
  sessionsRev: 0,
  readsRev: 0,
  bumpReads: () => set((s) => ({ readsRev: s.readsRev + 1 })),
  lootRev: 0,
  campaignRev: 0,
  ...FRESH,

  signedIn: (userId) => set({ authed: true, userId }),
  signedOut: () =>
    set({
      authed: false,
      decision: undefined,
      userId: undefined,
      campaigns: [],
      activity: {},
      campaignId: undefined,
      handoutFocus: undefined,
      ...FRESH,
    }),
  setCampaigns: (campaigns) =>
    set((s) => {
      // The server's counts are the truth; a live recording dot is kept until the table is read.
      const activity: Record<string, TableActivity> = {};
      for (const c of campaigns) {
        activity[c.id] = {
          chat: c.unreadChat ?? 0,
          whispers: c.unreadWhispers ?? 0,
          recording: s.activity[c.id]?.recording ?? false,
        };
      }
      if (s.campaignId && activity[s.campaignId])
        activity[s.campaignId] = { chat: 0, whispers: 0, recording: false };
      return { campaigns, activity };
    }),
  setLevel: (level) => {
    try {
      localStorage.setItem(LEVEL_KEY, level);
    } catch {
      /* kept for this session only */
    }
    set({ level });
  },
  clearActivity: (campaignId) =>
    set((s) => {
      const cur = s.activity[campaignId];
      if (!cur || (cur.chat === 0 && cur.whispers === 0 && !cur.recording)) return s;
      return {
        activity: { ...s.activity, [campaignId]: { chat: 0, whispers: 0, recording: false } },
      };
    }),
  pickCampaign: (campaignId) => {
    set({ campaignId, tab: 'chat', handoutFocus: undefined, ...FRESH });
    if (campaignId) get().clearActivity(campaignId);
  },
  setTab: (tab) => set({ tab, ...(tab === 'chat' ? { unread: 0 } : {}) }),
  openHandout: (id) => set({ tab: 'handouts', handoutFocus: id }),
  clearHandoutFocus: () => set({ handoutFocus: undefined }),
  setLive: (live) => set({ live }),
  setJoinPending: (joinPending) => set({ joinPending }),
  dismissDecision: () => set({ decision: undefined }),
  clearChatError: () => set({ chatError: undefined }),
  addLines: (lines) => set((s) => ({ lines: mergeLines(s.lines, lines) })),

  onFrame(type, data) {
    const s = get();
    switch (type) {
      case 'snapshot': {
        const d = data as {
          members?: Member[];
          recentChat?: unknown[];
          recentWhispers?: unknown[];
        };
        const incoming = [...(d.recentChat ?? []), ...(d.recentWhispers ?? [])]
          .map(lineFromFrame)
          .filter((l): l is ChatLine => l !== undefined);
        // A (re)connect: whatever changed while the socket was down is only in the lists.
        set({
          members: d.members ?? s.members,
          lines: mergeLines(s.lines, incoming),
          handoutsRev: s.handoutsRev + 1,
          sessionsRev: s.sessionsRev + 1,
          lootRev: s.lootRev + 1,
        });
        return;
      }
      case 'table.activity': {
        // Sent only for a table this browser is not viewing; no text, no sender.
        const d = data as { campaignId?: unknown; kind?: unknown };
        const kind = (['chat', 'whisper', 'recording'] as const).find((k) => k === d?.kind);
        if (typeof d?.campaignId !== 'string' || !kind) return;
        const id = d.campaignId;
        set((cur) => ({
          activity: { ...cur.activity, [id]: bumpActivity(cur.activity[id], kind as ActivityKind) },
        }));
        return;
      }
      case 'roster.update': {
        const d = data as { members?: Member[] };
        if (d.members) set({ members: d.members });
        return;
      }
      case 'party.state': {
        const d = data as {
          parties?: { id: string; name: string }[];
          assignments?: Record<string, string>;
          aside?: { dmId: string; playerId: string; startedAt?: number | null } | null;
        };
        const next: PartyStateLike = {
          parties: Array.isArray(d.parties) ? d.parties : [],
          assignments: d.assignments ?? {},
          aside: d.aside ?? null,
        };
        const nameOf = (id: string) => {
          const m = s.members.find((x) => x.userId === id);
          return m?.character?.name ?? m?.displayName ?? 'Someone';
        };
        // The first state after connecting is the starting point, not news.
        const lines = s.partiesSeen ? describePartyChange(s.parties, next, nameOf) : [];
        const after = s.lines.at(-1)?.id ?? null;
        set({
          parties: next,
          partiesSeen: true,
          notices: [
            ...s.notices,
            ...lines.map((text, i) => ({
              id: `party:${s.notices.length + i}:${text}`,
              text,
              after,
            })),
          ].slice(-50),
        });
        return;
      }
      case 'presence.update':
      case 'audio.update': {
        const members = applyPresenceFrame(s.members, type, data);
        if (members !== s.members) set({ members });
        return;
      }
      case 'chat.message':
      case 'chat.whisper': {
        const line = lineFromFrame(data);
        if (!line) return;
        const mine = line.fromId === s.userId;
        set({
          lines: mergeLines(s.lines, [line]),
          // The server's own lines ("Mira joined Cellar") are not someone speaking, so they never count as unread.
          unread: s.tab === 'chat' || mine || line.kind === 'notice' ? s.unread : s.unread + 1,
        });
        return;
      }
      case 'handout.shown':
      case 'handout.removed':
      case 'handout.changed':
        set({ handoutsRev: s.handoutsRev + 1 });
        return;
      case 'loot.dropped':
      case 'loot.claimed':
      case 'loot.removed':
      case 'loot.redropped': // the card moves: both apps draw cards by drop time, so a re-read puts it right
      case 'loot.confirmed':
        set({ lootRev: s.lootRev + 1 });
        return;
      case 'campaign.updated':
        set({ campaignRev: s.campaignRev + 1 });
        return;
      case 'notification': {
        // The server tells members about a scheduled, moved or cancelled session (and the DM about answers).
        const kind = (data as { kind?: unknown } | null)?.kind;
        if (typeof kind === 'string' && (kind.startsWith('session.') || kind.startsWith('rsvp.')))
          set({ sessionsRev: s.sessionsRev + 1 });
        return;
      }
      case 'join.request': {
        const next = s.campaignId
          ? applyJoinRequestFrame(s.joinPending, s.campaignId, data)
          : s.joinPending;
        if (next !== s.joinPending) set({ joinPending: next });
        return;
      }
      case 'join.decided': {
        const decision = parseDecided(data);
        if (decision) set({ decision });
        return;
      }
      case 'error': {
        const code = (data as { code?: unknown } | null)?.code;
        const message = typeof code === 'string' ? ERROR_FRAME_MESSAGES[code] : undefined;
        if (message) set({ chatError: message });
        return;
      }
      default:
        return;
    }
  },
}));
