/**
 * What a line of table chat is. Decided in docs/architecture/CHAT-COMMANDS.md: everything is in character
 * (`chat`) unless marked, and `ooc` (out of character) is the only kind kept out of the recording.
 */
export type ChatKind = 'chat' | 'say' | 'do' | 'ooc';

/**
 * What a stored line can be: anything a person sends, or a `notice`, a line the server writes about the table itself
 * ("Mira joined Cellar"). People cannot send a notice, so it is not a `ChatKind`.
 */
export type ChatLineKind = ChatKind | 'notice';

/** A per-language look for `say-<language>` lines: system font stacks only, chosen by the UI. */
export type ChatLanguageStyle =
  'plain' | 'flowing' | 'blocky' | 'angular' | 'rounded' | 'scratchy' | 'arcane' | 'mono';

export interface ChatLanguage {
  /** The wire key: what `lang` carries and what the server validates against. */
  key: string;
  /** "Elvish", "Deep Speech": shown in the caption ("in Elvish"). */
  name: string;
  style: ChatLanguageStyle;
  /** Other spellings accepted after `/say-` (never sent on the wire). */
  aliases: readonly string[];
}

/** Someone at the table, as the composer knows them. */
export interface ChatMember {
  id: string;
  name: string;
  characterName?: string | null;
  role: 'dm' | 'player';
}

/** An item still on the table (not taken), for `/take` and `/stash`. */
export interface ChatLootItem {
  id: string;
  name: string;
  quantity?: number;
}

export interface ChatContext {
  selfId: string;
  members: readonly ChatMember[];
  /** What is still available to take; the composer fills it from the party inventory. */
  loot?: readonly ChatLootItem[];
}

export type ChatRsvp = 'late' | 'no';

/** What the composer should do with the typed line. */
export type ParsedComposerInput =
  /** `speaker`: the DM speaking as a character (`/npc`); the server accepts it only from the DM. */
  | { type: 'send'; kind: ChatKind; lang?: string; text: string; speaker?: string }
  | { type: 'whisper'; recipientId: string; text: string }
  | { type: 'quick'; kind: 'ooc'; text: string; rsvp?: ChatRsvp }
  /** `/take` (for yourself) or `/stash` (for the party); with no `itemId`, open the inventory on what is available. */
  | { type: 'loot'; action: 'take' | 'stash'; itemId?: string }
  /** `/help`: open the help guide for this role (nothing is sent). */
  | { type: 'help'; role: 'dm' | 'player' }
  | { type: 'error'; message: string };

export interface ChatCommand {
  /** Without the slash. */
  name: string;
  aliases: readonly string[];
  usage: string;
  description: string;
  /** `whisper` commands become private lines; the rest set the kind of a public line. */
  kind: ChatKind | 'whisper' | 'loot' | 'help' | 'npc';
  /** Only the DM has it: left out of everyone else's list, and the server refuses it from anyone else. */
  dmOnly?: boolean;
  /** More lines to list for this one command in the autocomplete (each its own usage), e.g. a command with a second spelling. */
  alsoListed?: readonly { usage: string; description: string; insert: string }[];
}

export interface ChatSuggestion {
  /** What the list shows. */
  label: string;
  /** The full replacement text for the composer line. */
  insert: string;
  description: string;
  /** On a command: the heading it is listed under. */
  group?: CommandGroup;
  /** On a command: only the DM has it. */
  dmOnly?: boolean;
}

export type CommandGroup = 'In character' | 'Talk' | 'Loot' | 'Run the table' | 'Open' | 'Status';

export interface ChatSuggestions {
  kind: 'commands' | 'members' | 'languages' | 'loot' | 'none';
  items: ChatSuggestion[];
}
