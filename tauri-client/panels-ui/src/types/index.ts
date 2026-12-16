import type { GlossaryKind } from '@vtt-chat-app/shared';
import type { CharacterSheet, ItemType, Rarity } from '@vtt-chat-app/shared';

export type { ItemType, LootDraft, Rarity, SrdItem } from '@vtt-chat-app/shared';

/** `account_status` — never carries the session token. */
export interface AccountStatus {
  signedIn: boolean;
  server: string | null;
  campaignId: string | null;
  userId: string | null;
  displayName: string | null;
  avatarUrl?: string | null;
  campaigns: CampaignSummary[];
  /** Whether this account may make a new campaign; absent from an older app build or server, which reads as yes. */
  canCreateCampaign?: boolean;
}

export interface CampaignSummary {
  id: string;
  name: string;
  role: string;
  /** The DM's markdown description; empty when there is none. */
  description: string;
  /** Public (true) or Private. Invite links work either way. */
  allowJoin: boolean;
  /** The preset bard that tells this campaign's sessions (an id from BARD_PERSONAS); the Tavern Bard by default. */
  bard: string;
  /** The DM's name, shown on each table's card; absent from an older server. */
  dmName?: string | null;
  /** Who the DM is, so a session's answers can leave them out; absent from an older server. */
  dmUserId?: string | null;
  /** The DM's picture; absent when they have none (initials are shown) or from an older server. */
  dmAvatarUrl?: string | null;
  /** How many players sit at the table (the DM not counted); absent from an older server. */
  playerCount?: number | null;
  /** New public chat since you last read this table's chat (0 from an older server). */
  unreadChat?: number;
  /** New whispers to you since then. */
  unreadWhispers?: number;
}

export interface AccountError {
  code: string;
  message: string;
}

export interface Member {
  userId: string;
  displayName: string;
  /** The person's own portrait, used when their character has none. */
  avatarUrl?: string | null;
  role: 'dm' | 'player';
  character: {
    /** The linked D&D Beyond sheet's public address; absent or `null` when none is linked (or an older server). */
    sheetUrl?: string | null;
    name: string;
    avatarUrl?: string | null;
    race?: string | null;
    className?: string | null;
    level?: number | null;
    /** The linked D&D Beyond sheet's numbers, for the hover card (everyone at the table sees them). */
    sheet?: CharacterSheet | null;
  } | null;
  online: boolean;
  /** What they are connected with: the desktop app or the web app. Absent from an older server. */
  via?: 'web' | 'app' | null;
  inVoice: boolean;
  muted: boolean;
  /** Their own choice: online, away (in the room, mic closed) or offline (out of voice; chat stays on). */
  status: 'online' | 'away' | 'offline';
}

export interface ChatLine {
  id: string;
  from: { userId: string; name: string };
  /** Present for a whisper: the one other person who can read it. */
  to?: { userId: string; name: string };
  text: string;
  at: number;
  /** What the line is (CHAT-COMMANDS.md); a line from a server that predates kinds is `chat`. */
  kind: 'chat' | 'say' | 'do' | 'ooc' | 'notice';
  /** The language key of a `say` line. */
  lang?: string;
  /** The character a DM is speaking as (`/npc`); `from` is then the DM's account only for the DM. */
  speaker?: string;
  /** A handout card a whisper carries (the welcome, protocol 7): snapshotted, so it outlives the handout. */
  card?: WhisperCard;
}

/** The handout card inside a whisper: what the chat draws, and what it still says after the handout is deleted. */
export interface WhisperCard {
  handoutId: string;
  title: string;
  kind: 'image' | 'map' | 'pdf' | 'text';
  excerpt: string;
}

/** One forwarded server event (`sync:event`). */
export interface SyncEvent {
  t: string;
  d: unknown;
  seq?: number;
}

export interface Hydration {
  snapshot: SyncEvent | null;
  events: SyncEvent[];
}

/** The campaign's recording as the server last told us; `null` when nothing is recording. */
export interface RecordingView {
  recordingId: string;
  capturing: boolean;
  /** Epoch ms on the server's clock; `null` if the server did not say. */
  startedAt: number | null;
  /** The operator's grace period in seconds (how long the DM may be away), when the server said. */
  graceSeconds?: number;
  /** Where the session's content is processed, as the server says (protocol 4): this machine's own network, or off-site. */
  processing?: 'local' | 'offsite';
}

export type RecordingAction = 'start' | 'pause' | 'resume' | 'stop';

export interface Party {
  id: string;
  name: string;
  /** The colour slot the server gave the group when it was made; it never changes. */
  colour: number;
}

/** Voice groups as the server last told us (`party.state`). */
export interface PartyView {
  parties: Party[];
  /** userId → party id; absent means "not in a group". */
  assignments: Record<string, string>;
  split: boolean;
  /** A private talk in progress: the DM and one player hear only each other. */
  aside?: { dmId: string; playerId: string; startedAt?: number | null } | null;
}

/** A loot or handout notice shown inline in chat; `after` is the chat line it follows. */
export interface TableCard {
  id: string;
  kind: 'loot' | 'handout';
  title: string;
  quantity?: number;
  /** What a loot item is, when the server sent it (shown when the card is opened). */
  description?: string;
  /** A pile of coin rather than an item (`title` is then the currency). */
  coin?: boolean;
  itemType?: ItemType;
  rarity?: Rarity | null;
  claimedBy?: string | null;
  claimedFor?: ClaimedFor | null;
  split?: LootSplit | null;
  /** A handout's kind, so its card can show a picture or the start of the text. */
  handoutKind?: 'image' | 'map' | 'pdf' | 'text';
  /** The start of a text handout, for the card's three-line preview. */
  excerpt?: string;
  /** How many pictures a picture handout holds. */
  fileCount?: number;
  /** Who a handout was shared with: the whole party, or only chosen players (private). Absent from an older server. */
  audience?: 'all' | 'some';
  removed?: boolean;
  after: string | null;
}

/** A line the server wrote about the table in its chat when voice groups change ("Mira joined Cellar"). */
export interface TableNotice {
  id: string;
  text: string;
}

export type TimelineEntry =
  | { type: 'line'; line: ChatLine }
  | { type: 'card'; card: TableCard }
  | { type: 'notice'; notice: TableNotice };

export interface TableState {
  members: Member[];
  chat: ChatLine[];
  cards: TableCard[];
  recording: RecordingView | null;
  parties: PartyView;
  /** No older chat to load: the server ran out, or the panel holds `CHAT_LIMIT` lines. A snapshot resets it. */
  historyDone: boolean;
  /**
   * Where the unbroken loaded history starts (ms): the oldest public line of the snapshot, then of each
   * older page. Older chat is paged from here, not from `chat[0]`, which may be a whisper kept from much
   * earlier: paging from that would skip every line in between. `null` with no chat.
   */
  historyBefore: number | null;
}

export interface SoundButton {
  id: string;
  label: string;
  soundId: string;
  mode: 'oneshot' | 'loop';
  volume: number;
  note: string;
}
export interface SoundBoard {
  id: string;
  name: string;
  shared?: boolean;
  buttons: SoundButton[];
}
export interface SoundRecord {
  id: string;
  name: string;
  shared?: boolean;
  category?: string;
  /** The clips behind the sound (more than one varies it); only the count is used. */
  takes?: { id: string }[];
}
export type SoundScene = import('../lib/sceneDraft.js').SceneRecord;
export interface SoundLibrary {
  sounds: SoundRecord[];
  boards: SoundBoard[];
  scenes: SoundScene[];
}

export interface Handout {
  id: string;
  title: string;
  kind: 'image' | 'map' | 'pdf' | 'text';
  body: string | null;
  hasFile: boolean;
  /** Pictures in a picture handout (1 for a PDF, 0 for a note). */
  fileCount: number;
  visibility: 'dm' | 'all' | 'some';
  /** Players it was shown to (when `visibility` is `some`). Absent from an older server. */
  recipients?: string[];
  /** `#tag`s, lower-case and without the `#`. Absent from an older server. */
  tags?: string[];
  /** This person's own pin and archive (per person, never the DM's for everyone). */
  pinned?: boolean;
  archived?: boolean;
  /** This player has read it (protocol 7). The DM's are all read; absent from an older server. */
  read?: boolean;
  /** The campaign's one welcome handout (protocol 7): always pinned for a player, never archived. */
  welcome?: boolean;
  createdAt?: number;
}

export type ClaimedFor = 'self' | 'party' | 'split' | 'assigned';
export interface LootSplit {
  shares: { userId: string; amount: number; confirmed?: boolean }[];
  remainder: number;
}

export interface LootItem {
  id: string;
  kind: 'item' | 'coin';
  itemType: ItemType;
  rarity: Rarity | null;
  srdId: string | null;
  name: string;
  description: string;
  quantity: number;
  claimedBy: string | null;
  claimedFor: ClaimedFor | null;
  split: LootSplit | null;
  /** The DM's view only: a player has claimed it on their sheet, so it cannot be removed (no names). */
  locked?: boolean;
  /** "Claimed" (added to my sheet): yours, or the party stash's. The server leaves it out for the DM. */
  confirmed?: boolean;
  /** When the DM dropped it (ms); places its chat card when chat is rebuilt from the server. */
  droppedAt?: number | null;
}

export type RsvpStatus = 'yes' | 'late' | 'no';

export interface SessionView {
  session: {
    id: string;
    startsAt: number;
    /** Minutes the session is expected to run. */
    durationMinutes: number;
    title: string;
    notes: string;
    cancelledAt: number | null;
  };
  rsvps: { userId: string; status: RsvpStatus }[];
  counts: Record<RsvpStatus, number>;
  mine: RsvpStatus | null;
}

/** What `account_device_start` answers (`expiresAt` is the server's clock: informational only). */
export interface DeviceStart {
  requestId: string;
  userCode: string;
  pollSecret: string;
  expiresAt: number;
  approveUrl: string;
}

/** A `vtt-chat://connect` link the OS handed to the app: it fills the form, never signs in. */
export interface ConnectLink {
  server: string;
  code: string | null;
}

/** The person's own request on an open table (`GET /api/campaigns/open`); times are epoch ms. */
export interface MyJoinRequest {
  id: string;
  status: 'pending' | 'declined';
  createdAt: number;
  /** Declined only: when they may ask again. */
  retryAfter?: number;
}

export interface OpenCampaignCard {
  id: string;
  name: string;
  dmName: string;
  playerCount: number;
  myRequest: MyJoinRequest | null;
}

/** One row of the DM's list of requests. */
export interface JoinRequestRow {
  id: string;
  campaignId: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  message: string;
  status: 'pending' | 'approved' | 'declined';
  createdAt: number;
  decidedAt: number | null;
  decidedBy: string | null;
  /** The table is Private (Allow join is off): the request is kept but cannot be approved. */
  closed: boolean;
}

/** The DM's view of the current campaign's join requests. */
export interface JoinInbox {
  campaignId: string | null;
  allowJoin: boolean;
  requests: JoinRequestRow[];
}

/** An attachment to the DM's notes (a picture or a PDF). */
export interface GmNoteFile {
  id: string;
  /** The media file a Recall passage names; a 0.8.0 server does not send it. */
  mediaId?: string;
  name: string;
  kind: 'image' | 'pdf';
  mime: string;
  bytes: number;
  createdAt: number;
}

/** `GET gm/notes`: the DM's notes page, its attachments and the largest attachment this server takes. */
export interface GmNotesData {
  body: string;
  updatedAt: number | null;
  files: GmNoteFile[];
  maxFileBytes: number;
}

export interface GlossaryTerm {
  id: string;
  term: string;
  kind: GlossaryKind;
  aliases: string[];
  status: 'approved' | 'suggested';
  /** Memory fields (0.8.0 and on); an older server sends none of them. */
  gist?: string;
  source?: 'dm' | 'session' | 'recall';
  resolved?: boolean;
  timesSeen?: number;
  lastSeen?: { recordingId: string; number: number } | null;
  relations?: { id: string; otherId: string; otherName: string; fact: string }[];
  pendingGist?: { text: string } | null;
  nameSuggestions?: { id: string; name: string }[];
}
