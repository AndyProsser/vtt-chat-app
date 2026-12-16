import { searchItems, type ChatSuggestion, type SrdItem } from '@vtt-chat-app/shared';

import type { LootItem } from '../types/index.js';
import type { Role } from './commands.js';

export type CoinUnit = 'gp' | 'sp' | 'cp';

/** What `/loot …` asks for. `none` is a DM-only form typed by a player: it does nothing and shows nothing. */
export type LootCommand =
  | { kind: 'open' }
  | { kind: 'prep' | 'drop'; coin?: { amount: number; unit: CoinUnit }; query?: string }
  | { kind: 'listShelf' }
  | { kind: 'none' };

/** One prepared item, as far as the command needs to know it. */
export interface ShelfItem {
  id: string;
  name: string;
  kind: 'item' | 'coin';
  quantity: number;
}

/** What to do about a command: the call to make, or what to tell the DM. */
export type LootAction =
  | { do: 'prepare' | 'drop'; body: Record<string, unknown> }
  | { do: 'dropPrepared'; id: string }
  | { do: 'error'; message: string };

const COIN = /^(\d{1,6})\s*(gp|sp|cp)?$/i;

/**
 * Reads what followed `/loot`. Only the DM has `prep` and `drop`: for a player every form of them is `none`, so it is
 * swallowed rather than sent as chat or answered with an error that would tell them it exists.
 */
export function parseLootCommand(rest: string, role: Role): LootCommand {
  const text = rest.trim();
  const [verb = '', ...more] = text.split(/\s+/);
  const word = verb.toLowerCase();
  if (word !== 'prep' && word !== 'drop') return { kind: 'open' };
  if (role !== 'dm') return { kind: 'none' };
  const arg = more.join(' ').trim();
  if (arg === '') return word === 'drop' ? { kind: 'listShelf' } : { kind: 'open' };
  const coin = COIN.exec(arg);
  if (coin) {
    return {
      kind: word,
      coin: { amount: Number(coin[1]), unit: (coin[2]?.toLowerCase() ?? 'gp') as CoinUnit },
    };
  }
  return { kind: word, query: arg };
}

/** Loot that is on the table, and loot still prepared (no drop time): the DM's list holds both. */
export const onTable = <T extends Pick<LootItem, 'droppedAt'>>(items: readonly T[]): T[] =>
  items.filter((i) => i.droppedAt !== null);
export const onShelf = <T extends Pick<LootItem, 'droppedAt'>>(items: readonly T[]): T[] =>
  items.filter((i) => i.droppedAt === null);

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const coinBody = (c: { amount: number; unit: CoinUnit }) => ({
  name: c.unit,
  kind: 'coin',
  quantity: c.amount,
  itemType: 'coin',
});

/** The one SRD item a name means: an exact name, else the only match; never a guess between several. */
function srdPick(query: string): SrdItem | { error: string } {
  const found = searchItems({ query, limit: 10 });
  const exact = found.filter((i) => same(i.name, query));
  if (exact.length === 1) return exact[0]!;
  if (found.length === 1) return found[0]!;
  if (found.length === 0) {
    return { error: `No item called “${query}” in the SRD. Add a custom one from the Loot panel.` };
  }
  return {
    error: `“${query}” could be more than one item (${found
      .slice(0, 4)
      .map((i) => i.name)
      .join(', ')}…); type more of the name.`,
  };
}

/** Turns a parsed command into the call to make. Coin and SRD lookups are the app's; the server does the rest. */
export function resolveLootCommand(command: LootCommand, shelf: readonly ShelfItem[]): LootAction {
  if (command.kind === 'listShelf')
    return { do: 'error', message: 'Pick something from the list to drop.' };
  if (command.kind !== 'prep' && command.kind !== 'drop')
    return { do: 'error', message: 'Open the Loot panel to see the inventory.' };
  if (command.kind === 'drop') {
    const onIt = command.coin
      ? shelf.find(
          (s) =>
            s.kind === 'coin' &&
            same(s.name, command.coin!.unit) &&
            s.quantity === command.coin!.amount,
        )
      : (shelf.find((s) => same(s.name, command.query ?? '')) ??
        (shelf.filter((s) => s.name.toLowerCase().includes((command.query ?? '').toLowerCase()))
          .length === 1
          ? shelf.find((s) => s.name.toLowerCase().includes((command.query ?? '').toLowerCase()))
          : undefined));
    if (onIt) return { do: 'dropPrepared', id: onIt.id };
  }
  const verb = command.kind === 'prep' ? 'prepare' : 'drop';
  if (command.coin) return { do: verb, body: coinBody(command.coin) };
  const picked = srdPick(command.query ?? '');
  return 'error' in picked
    ? { do: 'error', message: picked.error }
    : { do: verb, body: { srdId: picked.id } };
}

const SHOWN = 8;
const VERBS: ChatSuggestion[] = [
  {
    label: '/loot prep <item or 50gp>',
    insert: '/loot prep ',
    description: 'Prepare loot to drop later',
  },
  {
    label: '/loot drop <item or 50gp>',
    insert: '/loot drop ',
    description: 'Drop prepared loot, or anything',
  },
];

/** The palette after `/loot `: the verbs, then the shelf (for drop) or the SRD matches (for prep). The DM's alone. */
export function lootSuggestions(
  text: string,
  role: Role,
  shelf: readonly ShelfItem[],
): ChatSuggestion[] {
  if (role !== 'dm') return [];
  const m = /^\/loot\s+(\S*)(?:\s+(.*))?$/i.exec(text.trimStart());
  if (!m) return [];
  const verb = m[1]!.toLowerCase();
  const arg = m[2];
  // Still choosing the verb ("/loot ", "/loot dr").
  if (arg === undefined) return VERBS.filter((s) => s.insert.startsWith(`/loot ${verb}`));
  const typed = (arg ?? '').trim().toLowerCase();
  if (verb === 'drop') {
    return shelf
      .filter((s) => typed === '' || s.name.toLowerCase().includes(typed))
      .slice(0, SHOWN)
      .map((s) => ({
        label: s.kind === 'coin' ? `${s.quantity} ${s.name}` : s.name,
        insert: `/loot drop ${s.kind === 'coin' ? `${s.quantity}${s.name}` : s.name}`,
        description: 'Prepared',
      }));
  }
  if (verb === 'prep' && typed.length >= 2) {
    return searchItems({ query: typed, limit: SHOWN }).map((i) => ({
      label: i.name,
      insert: `/loot prep ${i.name}`,
      description: i.rarity ?? i.type,
    }));
  }
  return [];
}
