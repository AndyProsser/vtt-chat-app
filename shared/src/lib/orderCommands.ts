import { COMMAND_ORDER } from '../consts/commandOrder.js';
import type { ChatSuggestion } from '../types/chat.js';

/**
 * Puts command suggestions in the composer's order, drops the ones this role cannot use, and marks each with its
 * group and whether it is the DM's. A command with no row goes last, in the order given.
 */
export function orderCommands(items: readonly ChatSuggestion[], isDm: boolean): ChatSuggestion[] {
  const placed: { at: number; item: ChatSuggestion }[] = [];
  for (const item of items) {
    const word = item.insert.trim().toLowerCase();
    const at = COMMAND_ORDER.findIndex(
      (r) => r.command === word || (r.aliases ?? []).includes(word),
    );
    const row = COMMAND_ORDER[at];
    if (!row) {
      placed.push({ at: COMMAND_ORDER.length, item });
      continue;
    }
    if (row.who === (isDm ? 'player' : 'dm')) continue;
    placed.push({
      at,
      item: { ...item, group: row.group, ...(row.who === 'dm' ? { dmOnly: true } : {}) },
    });
  }
  return placed.sort((a, b) => a.at - b.at).map((p) => p.item);
}
