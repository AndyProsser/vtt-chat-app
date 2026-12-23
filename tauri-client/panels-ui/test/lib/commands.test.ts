import { describe, expect, it } from 'vitest';

import type { ChatLine, Member } from '../../src/types/index.js';
import { commandPalette, lineKind, parseCommand } from '../../src/lib/commands.js';

const m = (userId: string, name: string, over: Partial<Member> = {}): Member => ({
  userId,
  displayName: name,
  role: 'player',
  character: null,
  online: true,
  inVoice: false,
  status: 'offline',
  muted: true,
  ...over,
});
const members = [
  m('dm1', 'Dee', { role: 'dm' }),
  m('u1', 'Amy', { character: { name: 'Aria' } }),
  m('u2', 'Bob'),
  m('u3', 'Alex'),
];
const player = { role: 'player' as const, selfId: 'u2', selfName: 'Bob', members };
const voices = ['normal', 'giant', 'imp', 'robot'];
const dm = { role: 'dm' as const, selfId: 'dm1', selfName: 'Dee', members, voices };

describe('parseCommand', () => {
  it('sends plain text as is, including text with a slash that is not first', () => {
    expect(parseCommand('hello there', player)).toEqual({ kind: 'say', text: 'hello there' });
    expect(parseCommand('see /w later', player)).toEqual({ kind: 'say', text: 'see /w later' });
  });

  it('whispers by character name or account name, case-insensitively', () => {
    expect(parseCommand('/w aria hi', player)).toEqual({
      kind: 'whisper',
      toUserId: 'u1',
      text: 'hi',
    });
    expect(parseCommand('/w DEE psst', player)).toMatchObject({ kind: 'whisper', toUserId: 'dm1' });
  });

  it('refuses a whisper to nobody, to an ambiguous name, or with no text', () => {
    expect(parseCommand('/w nobody hi', player)).toMatchObject({ kind: 'error' });
    expect((parseCommand('/w nobody hi', player) as { message: string }).message).toContain(
      'nobody',
    );
    expect(parseCommand('/w al hi', player)).toMatchObject({ kind: 'whisper', toUserId: 'u3' }); // unique prefix
    expect(parseCommand('/w a hi', player)).toMatchObject({ kind: 'error' }); // ambiguous
    expect(parseCommand('/w aria', player)).toMatchObject({ kind: 'error' });
  });

  it('lets a player message the DM, and tells the DM they are the DM', () => {
    expect(parseCommand('/dm psst', player)).toEqual({
      kind: 'whisper',
      toUserId: 'dm1',
      text: 'psst',
    });
    expect(parseCommand('/dm psst', dm)).toMatchObject({ kind: 'error' });
  });

  it('turns /me into an emote line', () => {
    expect(parseCommand('/me waves', player)).toEqual({ kind: 'say', text: '* Bob waves' });
    expect(parseCommand('/me', player)).toMatchObject({ kind: 'error' });
  });

  it('opens the help window for /help, for anyone', () => {
    expect(parseCommand('/help', dm)).toEqual({ kind: 'open', target: 'help' });
    expect(parseCommand('/HELP', player)).toEqual({ kind: 'open', target: 'help' });
  });

  it('hands /loot prep and /loot drop to the DM, and swallows them for a player', () => {
    expect(parseCommand('/loot prep 50gp', dm)).toEqual({
      kind: 'loot',
      command: { kind: 'prep', coin: { amount: 50, unit: 'gp' } },
    });
    expect(parseCommand('/loot drop', dm)).toEqual({
      kind: 'loot',
      command: { kind: 'listShelf' },
    });
    for (const text of ['/loot prep 50gp', '/loot drop', '/loot drop rope', '/loot prep sword']) {
      expect(parseCommand(text, player)).toEqual({ kind: 'none' });
    }
  });

  it('lists prep and drop in the palette for the DM only', () => {
    const names = (role: 'dm' | 'player') => commandPalette('/loot', role).map((c) => c.name);
    expect(names('dm')).toEqual(['/loot', '/loot prep', '/loot drop']);
    expect(names('player')).toEqual(['/loot']);
  });

  it('opens the inventory for /loot', () => {
    expect(parseCommand('/loot', dm)).toEqual({ kind: 'open', target: 'inventory' });
  });

  it('lets the DM pick a voice by name, refuses players and unknown voices, and lists the choices', () => {
    expect(parseCommand('/voice giant', dm)).toEqual({ kind: 'voice', name: 'giant' });
    expect(parseCommand('/voice  Robot ', dm)).toEqual({ kind: 'voice', name: 'robot' });
    expect(parseCommand('/voice normal', dm)).toEqual({ kind: 'voice', name: 'normal' });
    expect(parseCommand('/voice giant', player)).toEqual({ kind: 'none' });
    const unknown = parseCommand('/voice chipmunk', dm) as { message: string };
    expect(unknown.message).toContain('giant');
    expect(parseCommand('/voice', dm)).toEqual({ kind: 'voice', name: 'normal' });
    expect(parseCommand('/voice stop', dm)).toEqual({ kind: 'voice', name: 'normal' });
    // Before the app has listed its voices, the app itself judges the name.
    expect(parseCommand('/voice chipmunk', { ...dm, voices: [] })).toEqual({
      kind: 'voice',
      name: 'chipmunk',
    });
  });

  it('starts a scene by name, and stops it with nothing or with stop', () => {
    expect(parseCommand('/scene Tavern brawl', dm)).toEqual({
      kind: 'scene',
      name: 'Tavern brawl',
    });
    expect(parseCommand('/scene', dm)).toEqual({ kind: 'scene', name: null });
    expect(parseCommand('/scene STOP', dm)).toEqual({ kind: 'scene', name: null });
    expect(parseCommand('/scene tavern', player)).toEqual({ kind: 'none' });
  });

  it('opens the memory map with /campaign map, for the DM alone', () => {
    expect(parseCommand('/campaign map', dm)).toEqual({ kind: 'open', target: 'map' });
    expect(parseCommand('/campaign Map', dm)).toEqual({ kind: 'open', target: 'map' });
    expect(parseCommand('/campaign map', player)).toEqual({ kind: 'none' });
    expect(parseCommand('/campaign', dm)).toEqual({ kind: 'open', target: 'campaign' });
    expect(parseCommand('/campaign atlas', dm)).toMatchObject({ kind: 'error' });
    expect(parseCommand('/sounds map', dm)).toMatchObject({ kind: 'error' });
  });

  it('stops everything with /sounds stop, for the DM alone', () => {
    expect(parseCommand('/sounds stop', dm)).toEqual({ kind: 'sounds-stop' });
    expect(parseCommand('/sounds', dm)).toEqual({ kind: 'open', target: 'sounds' });
    expect(parseCommand('/sounds loud', dm)).toMatchObject({ kind: 'error' });
    expect(parseCommand('/sounds stop', player)).toEqual({ kind: 'none' });
  });

  it('errors on an unknown command and a lone slash', () => {
    expect(parseCommand('/unknown x', player)).toMatchObject({ kind: 'error' });
    expect(parseCommand('/', player)).toMatchObject({ kind: 'error' });
  });
});

describe('commandPalette', () => {
  it('lists commands matching what was typed, for this role', () => {
    expect(commandPalette('/w', 'player').map((c) => c.name)).toEqual(['/w']);
    expect(commandPalette('/', 'player').map((c) => c.name)).not.toContain('/voice');
    expect(commandPalette('/v', 'dm').map((c) => c.name)).toEqual(['/voice']);
    expect(commandPalette('/', 'player').map((c) => c.name)).toContain('/dm');
    expect(commandPalette('/', 'dm').map((c) => c.name)).not.toContain('/dm');
    expect(commandPalette('hello', 'player')).toEqual([]);
    // The voices themselves are listed once `/voice ` is typed, so the line stays short.
    expect(commandPalette('/v', 'dm')[0]!.help).toBe('Change your voice');
  });
});

describe('lineKind', () => {
  const line = (over: Partial<ChatLine>): ChatLine => ({
    id: '1',
    from: { userId: 'u2', name: 'Bob' },
    text: 'x',
    at: 1,
    kind: 'chat',
    ...over,
  });
  it('tells public, whisper and DM-private lines apart', () => {
    expect(lineKind(line({}), members)).toBe('public');
    expect(lineKind(line({ to: { userId: 'u1', name: 'Aria' } }), members)).toBe('whisper');
    expect(
      lineKind(
        line({ from: { userId: 'dm1', name: 'Dee' }, to: { userId: 'u1', name: 'Aria' } }),
        members,
      ),
    ).toBe('dm-private');
  });
});
