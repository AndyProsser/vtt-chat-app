import { BASE_CHAT_COMMANDS, CHAT_LANGUAGES } from '../consts/chat.js';
import type { ChatCommand, ChatContext, ChatSuggestion, ChatSuggestions } from '../types/chat.js';
import { findChatLanguage } from './chatCommands.js';
import { orderCommands } from './orderCommands.js';

const NONE: ChatSuggestions = { kind: 'none', items: [] };

/**
 * What the composer's autocomplete list should show for the line as typed so far. Every `insert` is the full
 * replacement text for the composer line, so a UI just sets the field to it.
 */
export const suggest = (input: string, ctx: ChatContext): ChatSuggestions => {
  if (!input.startsWith('/')) return NONE;

  // "/say-" and a prefix: the languages.
  const lang = /^\/say-(\S*)$/i.exec(input);
  if (lang) {
    const prefix = (lang[1] ?? '').toLowerCase();
    if (findChatLanguage(prefix)?.key === prefix) return NONE; // already complete
    const items: ChatSuggestion[] = CHAT_LANGUAGES.filter(
      (l) =>
        l.key.startsWith(prefix) ||
        l.name.toLowerCase().startsWith(prefix) ||
        l.aliases.some((a) => a.startsWith(prefix)),
    ).map((l) => ({
      label: `/say-${l.key}`,
      insert: `/say-${l.key} `,
      description: `Speak ${l.name}`,
    }));
    return items.length ? { kind: 'languages', items } : NONE;
  }

  // "/say " and the first word: the languages, picked with Tab or Enter. Nothing is guessed: once a space follows the word,
  // or when nothing matches, the line is plain speech in Common.
  const sayWord = /^\/say\s+(\S*)$/i.exec(input);
  const isDm = ctx.members.find((m) => m.id === ctx.selfId)?.role === 'dm';
  // A DM may also speak or act as a character (0.8.2): that is offered as a choice after the plain form, which stays the
  // default, just as it is for a player.
  const asNpc = (kind: 'say' | 'do'): ChatSuggestion => ({
    label: `/npc-${kind}`,
    insert: `/npc-${kind} `,
    description:
      kind === 'say'
        ? 'A character speaks (pick a name next)'
        : 'A character does something (pick a name next)',
  });
  if (isDm && /^\/do\s+$/i.test(input))
    return {
      kind: 'commands',
      items: [
        { label: '/do', insert: '/do ', description: 'Do something as yourself, the DM' },
        asNpc('do'),
      ],
    };
  if (sayWord) {
    const prefix = (sayWord[1] ?? '').toLowerCase();
    const items: ChatSuggestion[] = CHAT_LANGUAGES.filter(
      (l) =>
        prefix === '' ||
        l.key.startsWith(prefix) ||
        l.name.toLowerCase().startsWith(prefix) ||
        l.aliases.some((a) => a.startsWith(prefix)),
    ).map((l) => ({
      label: l.name,
      insert: `/say-${l.key} `,
      description: l.key === 'common' ? 'The default: just keep typing' : `Tab to speak ${l.name}`,
    }));
    if (isDm && (sayWord[1] ?? '') === '') items.push(asNpc('say'));
    return items.length ? { kind: 'languages', items } : NONE;
  }

  // "/npc " and the first word: the languages (the DM only), picked with Tab or Enter like `/say`.
  const npcWord = /^\/npc(?:-say)?\s+(\S*)$/i.exec(input);
  if (npcWord) {
    if (ctx.members.find((m) => m.id === ctx.selfId)?.role !== 'dm') return NONE;
    const prefix = (npcWord[1] ?? '').toLowerCase();
    const items: ChatSuggestion[] = CHAT_LANGUAGES.filter(
      (l) =>
        prefix !== '' &&
        (l.key.startsWith(prefix) ||
          l.name.toLowerCase().startsWith(prefix) ||
          l.aliases.some((a) => a.startsWith(prefix))),
    ).map((l) => ({
      label: l.name,
      insert: `/npc-say ${l.name} `,
      description: `Tab to speak ${l.name}`,
    }));
    return items.length ? { kind: 'languages', items } : NONE;
  }

  // "/take " or "/stash ": what is still available.
  const loot = /^\/(take|stash)\s+([\s\S]*)$/i.exec(input);
  if (loot) {
    const word = (loot[1] ?? '').toLowerCase();
    const typed = loot[2] ?? '';
    const prefix = typed.toLowerCase().trimStart();
    const available = ctx.loot ?? [];
    if (available.some((i) => i.name.toLowerCase() === prefix.trimEnd() && /\s$/.test(typed)))
      return NONE;
    const items: ChatSuggestion[] = available
      .filter((i) => i.name.toLowerCase().startsWith(prefix))
      .map((i) => ({
        label: i.name,
        insert: `/${word} ${i.name} `,
        description: i.quantity && i.quantity > 1 ? `×${i.quantity}` : 'Available',
      }));
    return items.length ? { kind: 'loot', items } : NONE;
  }

  // "/tell " or "/w ": the members.
  const tell = /^\/(tell|w)\s+([\s\S]*)$/i.exec(input);
  if (tell) {
    const word = (tell[1] ?? '').toLowerCase();
    const typed = tell[2] ?? '';
    const prefix = typed.toLowerCase();
    const others = ctx.members.filter((m) => m.id !== ctx.selfId);
    // A whole name followed by a space means the name is chosen; stop suggesting.
    const chosen = others.some((m) =>
      [m.name, m.characterName].some(
        (n) => n && prefix.trimEnd() === n.toLowerCase() && /\s$/.test(typed),
      ),
    );
    if (chosen) return NONE;
    const items: ChatSuggestion[] = [];
    for (const m of others) {
      const names = [m.characterName, m.name].filter((n): n is string => !!n);
      const hit = names.find((n) => n.toLowerCase().startsWith(prefix));
      if (hit === undefined) continue;
      const other = names.find((n) => n !== hit);
      items.push({
        label: hit,
        insert: `/${word} ${hit} `,
        description: m.role === 'dm' ? 'DM' : (other ?? 'Player'),
      });
    }
    return items.length ? { kind: 'members', items } : NONE;
  }

  // "/xxx" with no space yet: the commands.
  const cmd = /^\/(\S*)$/.exec(input);
  if (cmd) {
    const prefix = (cmd[1] ?? '').toLowerCase();
    const items: ChatSuggestion[] = [];
    // For the DM, `/say` and `/do` are followed by their character forms: choices, not the default.
    const npcFollow = (name: string): ChatCommand | undefined =>
      name === 'say' || name === 'do'
        ? BASE_CHAT_COMMANDS.find((n) => n.name === `npc-${name}`)
        : undefined;
    for (const c of BASE_CHAT_COMMANDS) {
      if (c.dmOnly && !isDm) continue;
      const word = [c.name, ...c.aliases].find((n) => n.startsWith(prefix));
      if (word === undefined) continue;
      items.push({
        label: c.usage.replace(/^\/\S+/, `/${word}`),
        insert: `/${word} `,
        description: c.description,
      });
      const follow = isDm ? npcFollow(c.name) : undefined;
      if (follow)
        items.push({
          label: follow.usage,
          insert: `/${follow.name} `,
          description: follow.description,
        });
      // A command with more than one form lists each on its own line.
      for (const extra of c.alsoListed ?? [])
        items.push({ label: extra.usage, insert: extra.insert, description: extra.description });
    }
    // Once each: the character form may already have been listed in its own place.
    const seen = new Set<string>();
    const once = orderCommands(
      items.filter((i) => !seen.has(i.insert) && !!seen.add(i.insert)),
      isDm,
    );
    return once.length ? { kind: 'commands', items: once } : NONE;
  }
  return NONE;
};
