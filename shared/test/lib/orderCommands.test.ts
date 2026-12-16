import { describe, expect, it } from 'vitest';

import { COMMAND_ORDER } from '../../src/consts/commandOrder.js';
import { BASE_CHAT_COMMANDS } from '../../src/consts/chat.js';
import { suggest } from '../../src/lib/chatSuggest.js';
import { orderCommands } from '../../src/lib/orderCommands.js';

const ctx = (role: 'dm' | 'player') => ({
  selfId: 'me',
  members: [{ id: 'me', name: 'Me', role }],
});
const inserts = (items: { insert: string }[]) => items.map((i) => i.insert.trim());

describe('the command list', () => {
  it('is grouped by what you are doing, for the DM, without /dm', () => {
    expect(inserts(suggest('/', ctx('dm')).items)).toEqual([
      '/say',
      '/npc-say',
      '/do',
      '/npc-do',
      '/tell',
      '/ooc',
      '/take',
      '/stash',
      '/help',
      '/brb',
      '/afk',
      '/back',
      '/late',
      '/cant',
      '/work',
    ]);
  });
  it('is the same for a player, without the DM’s commands and with /dm', () => {
    expect(inserts(suggest('/', ctx('player')).items)).toEqual([
      '/say',
      '/do',
      '/tell',
      '/dm',
      '/ooc',
      '/take',
      '/stash',
      '/help',
      '/brb',
      '/afk',
      '/back',
      '/late',
      '/cant',
      '/work',
    ]);
  });
  it('marks each command with its group, and the DM’s as theirs', () => {
    const items = suggest('/', ctx('dm')).items;
    expect(items.find((i) => i.insert === '/npc-say ')).toMatchObject({
      group: 'In character',
      dmOnly: true,
    });
    expect(items.find((i) => i.insert === '/say ')).toMatchObject({ group: 'In character' });
    expect(items.find((i) => i.insert === '/say ')?.dmOnly).toBeFalsy();
  });
  it('puts an alias where its command goes', () => {
    expect(inserts(suggest('/w', ctx('player')).items)).toEqual(['/w', '/work']);
  });
  it('has a place for every shared command, so a new one cannot be added without choosing it', () => {
    const placed = COMMAND_ORDER.map((r) => r.command);
    for (const c of BASE_CHAT_COMMANDS) expect(placed, c.name).toContain(`/${c.name}`);
  });
  it('puts a command it has never heard of last', () => {
    const items = [
      { label: '/zap', insert: '/zap ', description: '' },
      { label: '/say', insert: '/say ', description: '' },
    ];
    expect(inserts(orderCommands(items, false))).toEqual(['/say', '/zap']);
  });
});
