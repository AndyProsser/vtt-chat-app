import type { ChatCommand, ChatKind, ChatLanguage } from '../types/chat.js';

export const CHAT_KINDS: readonly ChatKind[] = ['chat', 'say', 'do', 'ooc'];

/** The D&D 5e languages. `lang` on the wire is one of these keys; the server rejects anything else. */
export const CHAT_LANGUAGES: readonly ChatLanguage[] = [
  { key: 'common', name: 'Common', style: 'plain', aliases: [] },
  { key: 'dwarvish', name: 'Dwarvish', style: 'blocky', aliases: ['dwarven', 'dwarf'] },
  { key: 'elvish', name: 'Elvish', style: 'flowing', aliases: ['elven', 'elf'] },
  { key: 'giant', name: 'Giant', style: 'blocky', aliases: [] },
  { key: 'gnomish', name: 'Gnomish', style: 'rounded', aliases: ['gnome'] },
  { key: 'goblin', name: 'Goblin', style: 'scratchy', aliases: ['goblinoid'] },
  { key: 'halfling', name: 'Halfling', style: 'rounded', aliases: [] },
  { key: 'orc', name: 'Orc', style: 'angular', aliases: ['orcish'] },
  { key: 'abyssal', name: 'Abyssal', style: 'angular', aliases: [] },
  { key: 'celestial', name: 'Celestial', style: 'flowing', aliases: [] },
  { key: 'draconic', name: 'Draconic', style: 'arcane', aliases: ['dragon'] },
  { key: 'deep-speech', name: 'Deep Speech', style: 'arcane', aliases: ['deepspeech'] },
  { key: 'infernal', name: 'Infernal', style: 'angular', aliases: [] },
  { key: 'primordial', name: 'Primordial', style: 'arcane', aliases: [] },
  { key: 'sylvan', name: 'Sylvan', style: 'flowing', aliases: [] },
  { key: 'undercommon', name: 'Undercommon', style: 'scratchy', aliases: [] },
  {
    key: 'thieves-cant',
    name: "Thieves' cant",
    style: 'mono',
    aliases: ['thieves', 'thievescant'],
  },
  { key: 'druidic', name: 'Druidic', style: 'flowing', aliases: ['druid'] },
];

/** The fixed commands. `say-<language>` commands are generated from the language table (see `chatCommands`). */
export const BASE_CHAT_COMMANDS: readonly ChatCommand[] = [
  {
    name: 'say',
    aliases: [],
    usage: '/say [language] <text>',
    description: 'The character speaks, in quotation marks; Tab picks a language, else Common',
    kind: 'say',
  },
  {
    name: 'do',
    aliases: ['me'],
    usage: '/do <text>',
    description: 'A small action, maybe a skill check: nods to the trader, jumps the puddle',
    kind: 'do',
  },
  {
    name: 'take',
    aliases: [],
    usage: '/take [item]',
    description: 'Take an item that is available, for yourself',
    kind: 'loot',
  },
  {
    name: 'stash',
    aliases: [],
    usage: '/stash [item]',
    description: 'Take an item that is available, for the party stash',
    kind: 'loot',
  },
  {
    name: 'ooc',
    aliases: [],
    usage: '/ooc <text>',
    description: 'Out of character; never recorded',
    kind: 'ooc',
  },
  {
    name: 'tell',
    aliases: ['w'],
    usage: '/tell <name> <text>',
    description: 'Whisper to one person at the table',
    kind: 'whisper',
  },
  {
    name: 'dm',
    aliases: [],
    usage: '/dm <text>',
    description: 'Whisper to the DM',
    kind: 'whisper',
  },
  {
    name: 'late',
    aliases: [],
    usage: '/late [note]',
    description: 'Running late (also RSVPs "late")',
    kind: 'ooc',
  },
  {
    name: 'cant',
    aliases: [],
    usage: '/cant [note]',
    description: 'Can\'t make it (also RSVPs "no")',
    kind: 'ooc',
  },
  {
    name: 'work',
    aliases: [],
    usage: '/work',
    description: 'Still at work (also RSVPs "late")',
    kind: 'ooc',
  },
  {
    name: 'brb',
    aliases: [],
    usage: '/brb [note]',
    description: 'Be right back',
    kind: 'ooc',
  },
  {
    name: 'afk',
    aliases: [],
    usage: '/afk [note]',
    description: 'Away from the keyboard',
    kind: 'ooc',
  },
  {
    name: 'back',
    aliases: [],
    usage: '/back',
    description: 'Back at the keyboard',
    kind: 'ooc',
  },
  {
    name: 'npc-say',
    // `/npc` is the older, shorter name: it still works, and `/npc do <name> "action"` with it.
    aliases: ['npc'],
    usage: '/npc-say [language] <name> "words"',
    description:
      'Speak as a character, in quotation marks (the DM only); a language first is optional',
    kind: 'npc',
    dmOnly: true,
  },
  {
    name: 'npc-do',
    aliases: [],
    usage: '/npc-do <name> "action"',
    description: 'A character does something: a small action line (the DM only)',
    kind: 'npc',
    dmOnly: true,
  },
  {
    name: 'help',
    aliases: [],
    usage: '/help',
    description: 'Open the help guide for your role',
    kind: 'help',
  },
];
