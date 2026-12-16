import type { CommandGroup } from '../types/chat.js';

/**
 * Where each slash command sits in the composer's list: grouped by what you are doing, ordered by hand inside a group.
 * One table for the desktop and the phone, including the desktop-only commands. A new command gets a row here.
 */
export const COMMAND_ORDER: readonly {
  command: string;
  aliases?: readonly string[];
  group: CommandGroup;
  who: 'all' | 'dm' | 'player';
}[] = [
  { command: '/say', group: 'In character', who: 'all' },
  { command: '/npc-say', aliases: ['/npc'], group: 'In character', who: 'dm' },
  { command: '/do', aliases: ['/me'], group: 'In character', who: 'all' },
  { command: '/npc-do', group: 'In character', who: 'dm' },
  { command: '/tell', aliases: ['/w'], group: 'Talk', who: 'all' },
  { command: '/dm', group: 'Talk', who: 'player' },
  { command: '/ooc', group: 'Talk', who: 'all' },
  { command: '/loot', group: 'Loot', who: 'all' },
  { command: '/take', group: 'Loot', who: 'all' },
  { command: '/stash', group: 'Loot', who: 'all' },
  { command: '/loot prep', group: 'Loot', who: 'dm' },
  { command: '/loot drop', group: 'Loot', who: 'dm' },
  { command: '/voice', group: 'Run the table', who: 'dm' },
  { command: '/scene', group: 'Run the table', who: 'dm' },
  { command: '/sounds', group: 'Run the table', who: 'dm' },
  { command: '/sounds stop', group: 'Run the table', who: 'dm' },
  { command: '/recall', group: 'Run the table', who: 'dm' },
  { command: '/handouts', group: 'Open', who: 'all' },
  { command: '/history', group: 'Open', who: 'all' },
  { command: '/campaign', group: 'Open', who: 'dm' },
  { command: '/help', group: 'Open', who: 'all' },
  { command: '/brb', group: 'Status', who: 'all' },
  { command: '/afk', group: 'Status', who: 'all' },
  { command: '/back', group: 'Status', who: 'all' },
  { command: '/late', group: 'Status', who: 'all' },
  { command: '/cant', group: 'Status', who: 'all' },
  { command: '/work', group: 'Status', who: 'all' },
];
