import {
  orderCommands,
  suggest,
  type ChatContext,
  type ChatSuggestion,
} from '@vtt-chat-app/shared';

import { commandPalette, type Role } from './commands.js';
import { lootSuggestions, type ShelfItem } from './lootCommand.js';
import { npcNameSuggestions, type NpcName } from './npcNames.js';

/** The app's own commands (they open a window instead of sending a line), added to the shared command list. */
export const LOCAL = [
  '/voice',
  '/scene',
  '/sounds stop',
  '/loot',
  '/loot prep',
  '/loot drop',
  '/handouts',
  '/history',
  '/sounds',
  '/recall',
  '/campaign',
  '/help',
];

/** Local commands that do something useful typed by themselves: Enter runs them, even with the picker up. */
export const RUNS_BARE = [
  '/loot',
  '/handouts',
  '/history',
  '/sounds',
  '/recall',
  '/campaign',
  '/voice',
  '/scene',
];

/** What `/voice` and `/scene` choose from, and what is on now. */
export interface SoundChoices {
  voices: readonly string[];
  voice: string;
  scenes: readonly { id: string; name: string }[];
  scene: string | undefined;
}

/** The choices after `/voice ` or `/scene `, stop first. `null` when neither is being typed. */
function soundSuggestions(
  text: string,
  role: Role,
  sound: SoundChoices | undefined,
): ComposerSuggestion[] | null {
  const match = /^\/(voice|scene)\s+([\s\S]*)$/i.exec(text);
  if (!match) return null;
  if (role !== 'dm' || !sound) return [];
  const verb = match[1]!.toLowerCase();
  const typed = match[2]!.toLowerCase();
  const item = (value: string, description: string): ComposerSuggestion => ({
    label: value,
    insert: `/${verb} ${value}`,
    description,
    run: true,
  });
  const choices =
    verb === 'voice'
      ? sound.voices
          .filter((v) => v !== 'normal')
          .map((v) => item(v, v === sound.voice ? '● now' : ''))
      : sound.scenes.map((s) => item(s.name, s.id === sound.scene ? '● now' : ''));
  const stop = item('stop', verb === 'voice' ? 'Back to your own voice' : 'Stop the scene');
  return [stop, ...choices].filter((c) => c.label.toLowerCase().startsWith(typed));
}

/**
 * What the composer offers while typing: the shared suggestions, plus the commands only this app has. A command is offered
 * once, however many lists name it (the shared list already has `/help`).
 */
export function composerSuggestions(
  text: string,
  ctx: ChatContext,
  role: Role,
  voices: readonly string[],
  npcNames: readonly NpcName[] = [],
  shelf: readonly ShelfItem[] = [],
  /** Commands this table cannot run (no Recall on this server), left out of the list. */
  unavailable: readonly string[] = [],
  sound?: SoundChoices,
): ComposerSuggestion[] {
  const sounds = soundSuggestions(text, role, sound);
  if (sounds) return sounds;
  // After "/loot " the DM is offered prep and drop, then the shelf or the SRD matches.
  const loot = lootSuggestions(text, role, shelf);
  if (loot.length > 0) return dedupe(loot);
  // The DM's remembered NPCs come first while `/npc` is being typed (only a DM is offered them).
  const npcs: ComposerSuggestion[] = role === 'dm' ? npcNameSuggestions(text, npcNames) : [];
  const found = suggest(text, ctx);
  // While the command word itself is being typed, this app's commands are offered whether or not a shared one also
  // starts that way (`/l` matches `/late`, `/lo` matches nothing shared).
  const typingCommand = found.kind === 'none' && /^\/\S*$/.test(text);
  if (found.kind !== 'commands' && !typingCommand) return dedupe([...npcs, ...found.items]);
  const local = commandPalette(text, role, voices)
    .filter((c) => LOCAL.includes(c.name) && !unavailable.includes(c.name))
    .map((c) => ({ label: c.usage, insert: `${c.name} `, description: c.help }));
  // Ordered after the two lists are merged: the groups cut across which list a command came from.
  return orderCommands(dedupe([...found.items, ...local]), role === 'dm');
}

/** A suggestion, and for a remembered NPC the name its X forgets. */
export type ComposerSuggestion = ChatSuggestion & {
  forget?: string;
  /** Choosing it runs it at once, rather than only filling the box. */
  run?: boolean;
};

function dedupe(items: ComposerSuggestion[]): ComposerSuggestion[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = item.insert.trim().toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
