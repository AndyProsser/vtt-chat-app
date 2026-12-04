import { suggest, type ChatContext, type ChatSuggestion } from '@vtt-chat-app/shared';

import { commandPalette, type Role } from './commands.js';

/** The app's own commands (they open a window instead of sending a line), added to the shared command list. */
export const LOCAL = ['/voice', '/loot', '/help'];

/**
 * What the composer offers while typing: the shared suggestions, plus the commands only this app has. A command is offered
 * once, however many lists name it (the shared list already has `/help`).
 */
export function composerSuggestions(
  text: string,
  ctx: ChatContext,
  role: Role,
  voices: readonly string[],
): ChatSuggestion[] {
  const found = suggest(text, ctx);
  if (found.kind !== 'commands') return found.items;
  const local = commandPalette(text, role, voices)
    .filter((c) => LOCAL.includes(c.name))
    .map((c) => ({ label: c.usage, insert: `${c.name} `, description: c.help }));
  const seen = new Set<string>();
  return [...found.items, ...local].filter((item) => {
    const key = item.insert.trim().toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
