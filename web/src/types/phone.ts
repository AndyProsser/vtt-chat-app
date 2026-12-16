import type { CharacterSheet, ChatLineKind } from '@vtt-chat-app/shared';

/** What the phone app reads from the server. Only the fields it uses. */

export type Role = 'dm' | 'player';

export interface Member {
  userId: string;
  displayName: string;
  role: Role;
  /** The person's own portrait, used when their character has none. */
  avatarUrl?: string | null;
  character: {
    /** The linked D&D Beyond sheet's public address; absent or `null` when none is linked (or an older server). */
    sheetUrl?: string | null;
    name: string;
    avatarUrl?: string | null;
    race?: string | null;
    className?: string | null;
    level?: number | null;
    /** The linked D&D Beyond sheet's numbers (everyone at the table sees them). */
    sheet?: CharacterSheet | null;
  } | null;
  online: boolean;
  /** What they are connected with: the desktop app or this web app. Absent from an older server. */
  via?: 'web' | 'app' | null;
  /** Their own choice (online, away, or offline = out of voice, chat still on). Absent from old servers. */
  status?: 'online' | 'away' | 'offline';
}

export interface CampaignItem {
  id: string;
  name: string;
  role: Role;
  /** DM view of the campaign: it takes requests to join. Absent from an older server. */
  allowJoin?: boolean;
  /** The DM's Markdown description of the table; empty when there is none. */
  description?: string;
  /** The storyteller the DM chose (an id from the shared list). */
  bard?: string;
  /** The DM's name, shown on each table's card; absent from an older server. */
  dmName?: string | null;
  /** Who the DM is, so a session's answers can leave them out; absent from an older server. */
  dmUserId?: string | null;
  /** The DM's picture (initials are shown without one); absent from an older server. */
  dmAvatarUrl?: string | null;
  /** How many players sit at the table (the DM not counted); absent from an older server. */
  playerCount?: number | null;
  /** New public chat since you last read this table's chat (absent from an older server). */
  unreadChat?: number;
  /** New whispers to you since then. */
  unreadWhispers?: number;
}

/** One line of the chat, public or whisper, from history or from the live stream. */
export interface ChatLine {
  id: string;
  at: number;
  fromId: string | null;
  fromName: string;
  /** Set for a whisper: who it was sent to. */
  toId: string | null;
  text: string;
  /** What kind of line: a missing kind from the server (old rows, old servers) is `chat`. */
  kind: ChatLineKind;
  /** Only on a `say` line: the language key (see CHAT_LANGUAGES). */
  lang?: string;
  /** The character a DM is speaking as (`/npc`). A player's copy has no account (`fromId` null) and `fromName` is this name. */
  speaker?: string;
  /** A handout card a whisper carries (the welcome, protocol 7): snapshotted, so it outlives the handout. */
  card?: WhisperCard;
}

/** The handout card inside a whisper: what the chat draws, and what it still says after the handout is deleted. */
export interface WhisperCard {
  handoutId: string;
  title: string;
  kind: HandoutKind;
  excerpt: string;
}

export type RsvpStatus = 'yes' | 'late' | 'no';

export interface SessionItem {
  session: {
    id: string;
    startsAt: number;
    durationMinutes: number;
    title: string;
    notes: string;
    cancelledAt: number | null;
  };
  counts: Record<RsvpStatus, number>;
  /** Who answered what, the DM's own answer included. */
  rsvps?: { userId: string; status: RsvpStatus }[];
  mine: RsvpStatus | null;
}

export type HandoutKind = 'text' | 'image' | 'map' | 'pdf';

export interface HandoutItem {
  id: string;
  title: string;
  kind: HandoutKind;
  body: string | null;
  fileCount: number;
  /** Who can see it: only the DM (a draft), everyone, or chosen players. Absent from an older server. */
  visibility?: 'dm' | 'all' | 'some';
  /** Players it was shown to. Absent from an older server. */
  recipients?: string[];
  /** `#tag`s without the `#`. Absent from an older server. */
  tags?: string[];
  /** This person's own pin and archive. Absent from an older server. */
  pinned?: boolean;
  archived?: boolean;
  /** This player has read it (protocol 7). Absent from an older server; the DM's are always read. */
  read?: boolean;
  /** The campaign's one welcome handout (protocol 7): always pinned for a player, never archived. */
  welcome?: boolean;
  createdAt: number;
}

export interface RecordingItem {
  id: string;
  startedAt: number;
  stoppedAt: number | null;
  status: string;
  summaries: string[];
  /** The storyteller's title for the session; null before there is a tale. Absent from an older server. */
  title?: string | null;
  /** Whether this person has read it. Absent from an older server. */
  read?: boolean;
}

export interface SummaryItem {
  kind: string;
  subject: string | null;
  visibility: string;
  text: string;
  createdAt: number;
  /** A chapter summary: the scene the chapter began in. */
  title?: string;
}

export type LiveState = 'connecting' | 'live' | 'offline';

/** One match from the history search. The snippet is escaped text with the matches in <mark> tags. */
export interface SearchHit {
  recordingId: string;
  source: 'transcript' | 'summary' | 'chat';
  kind?: string;
  speakerName?: string;
  atMs?: number;
  snippet: string;
  /** The session's title and start, and the tab the hit belongs to. Absent from an older server. */
  title?: string | null;
  startedAt?: number;
  tab?: 'tale' | 'heroes' | 'story' | 'notes';
}

export type LootClaimedFor = 'self' | 'party' | 'split' | 'assigned';

/** One thing in the party's loot: what it is, and who (if anyone) took it. */
export interface LootItem {
  id: string;
  kind: 'item' | 'coin';
  itemType: string;
  rarity: string | null;
  name: string;
  description: string;
  quantity: number;
  /** When the DM dropped it; `null` while it is prepared, on the DM's shelf (protocol 7). */
  droppedAt: number | null;
  /** The SRD item it was made from; `null` for a custom item. */
  srdId?: string | null;
  claimedBy: string | null;
  claimedFor: LootClaimedFor | null;
  split: {
    shares: { userId: string; amount: number; confirmed?: boolean }[];
    remainder: number;
  } | null;
  /** The DM's view only: a player has claimed it on their sheet, so it cannot be removed (no names). */
  locked?: boolean;
  /** "Claimed" (added to my sheet): yours, or the party stash's. The server leaves it out for the DM. */
  confirmed?: boolean;
}

/** One picture or PDF attached to the DM's notes. */
export interface GmNoteFileItem {
  id: string;
  name: string;
  kind: 'image' | 'pdf';
  mime: string;
  bytes: number;
  createdAt: number;
}

/** The DM's notes page. */
export interface GmNotesData {
  body: string;
  updatedAt: number | null;
  files: GmNoteFileItem[];
  maxFileBytes: number;
}
