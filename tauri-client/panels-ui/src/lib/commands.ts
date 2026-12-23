import type { ChatLine, Member } from '../types/index.js';
import { parseLootCommand, type LootCommand } from './lootCommand.js';

export type Role = 'dm' | 'player';

export type Parsed =
  | { kind: 'say'; text: string }
  | { kind: 'whisper'; toUserId: string; text: string }
  | { kind: 'voice'; name: string }
  | { kind: 'loot'; command: LootCommand }
  /** A form that is not for this person: swallowed, nothing sent and nothing shown. */
  | { kind: 'none' }
  | {
      kind: 'open';
      target: 'inventory' | 'help' | 'handouts' | 'history' | 'sounds' | 'campaign' | 'map';
    }
  | { kind: 'recall'; query: string }
  /** Start the named scene, or stop the one playing (`null`). */
  | { kind: 'scene'; name: string | null }
  | { kind: 'sounds-stop' }
  | { kind: 'error'; message: string };

export interface CommandContext {
  role: Role;
  selfId: string | null;
  selfName: string;
  members: Member[];
  /** The voices `/voice` accepts (from the app's catalogue). Empty before it has loaded: the app then judges. */
  voices?: readonly string[];
}

export interface CommandInfo {
  name: string;
  usage: string;
  help: string;
  roles: Role[];
}

/** The slash commands offered in the palette. */
export const COMMANDS: readonly CommandInfo[] = [
  { name: '/w', usage: '/w <name> <text>', help: 'Whisper to one person', roles: ['dm', 'player'] },
  { name: '/dm', usage: '/dm <text>', help: 'Message only the DM', roles: ['player'] },
  {
    name: '/me',
    usage: '/me <text>',
    help: 'An emote: * you do something',
    roles: ['dm', 'player'],
  },
  {
    name: '/voice',
    usage: '/voice <name>',
    help: 'Change your voice',
    roles: ['dm'],
  },
  { name: '/scene', usage: '/scene <name>', help: 'Start or stop a scene', roles: ['dm'] },
  {
    name: '/sounds stop',
    usage: '/sounds stop',
    help: 'Stop all sounds, scenes and voices',
    roles: ['dm'],
  },
  { name: '/handouts', usage: '/handouts', help: 'Open the handouts', roles: ['dm', 'player'] },
  { name: '/history', usage: '/history', help: 'Open session history', roles: ['dm', 'player'] },
  { name: '/sounds', usage: '/sounds', help: 'Open sound effects and voices', roles: ['dm'] },
  {
    name: '/recall',
    usage: '/recall <words>',
    help: 'Search the campaign’s memory',
    roles: ['dm'],
  },
  {
    name: '/campaign',
    usage: '/campaign',
    help: 'Open your notes and glossary (/campaign map for the map)',
    roles: ['dm'],
  },
  { name: '/help', usage: '/help', help: 'Open the help guide', roles: ['dm', 'player'] },
  { name: '/loot', usage: '/loot', help: 'Open the party inventory', roles: ['dm', 'player'] },
  {
    name: '/loot prep',
    usage: '/loot prep <item or 50gp>',
    help: 'Prepare loot to drop later',
    roles: ['dm'],
  },
  {
    name: '/loot drop',
    usage: '/loot drop <item or 50gp>',
    help: 'Drop prepared loot, or anything',
    roles: ['dm'],
  },
];

const err = (message: string): Parsed => ({ kind: 'error', message });

/** Who `name` means: exact match on character or account name, else a unique prefix. */
function findMember(name: string, ctx: CommandContext): Member | 'none' | 'ambiguous' {
  const wanted = name.toLowerCase();
  const names = (m: Member) =>
    [m.character?.name, m.displayName].map((n) => (n ?? '').toLowerCase());
  const others = ctx.members.filter((m) => m.userId !== ctx.selfId);
  const exact = others.filter((m) => names(m).includes(wanted));
  const pool =
    exact.length > 0 ? exact : others.filter((m) => names(m).some((n) => n.startsWith(wanted)));
  if (pool.length === 0) return 'none';
  return pool.length === 1 ? pool[0]! : 'ambiguous';
}

/** Turns what was typed into what to do. Nothing that fails to parse is ever sent as chat. */
export function parseCommand(input: string, ctx: CommandContext): Parsed {
  const text = input.trim();
  if (!text.startsWith('/')) return { kind: 'say', text };
  const [command = '', ...rest] = text.split(/\s+/);
  const body = text.slice(command.length).trim();
  switch (command.toLowerCase()) {
    case '/w': {
      const [name, ...words] = rest;
      const message = words.join(' ');
      if (!name) return err('Whisper to whom? Try /w name message');
      const target = findMember(name, ctx);
      if (target === 'none') return err(`No one called “${name}” at this table.`);
      if (target === 'ambiguous')
        return err(`“${name}” could be more than one person; type more of the name.`);
      if (!message) return err(`What should I whisper to ${name}?`);
      return { kind: 'whisper', toUserId: target.userId, text: message };
    }
    case '/dm': {
      if (ctx.role === 'dm') return err('You are the DM.');
      const dm = ctx.members.find((m) => m.role === 'dm');
      if (!dm) return err('There is no DM at this table yet.');
      return body
        ? { kind: 'whisper', toUserId: dm.userId, text: body }
        : err('What should I tell the DM?');
    }
    case '/me':
      return body
        ? { kind: 'say', text: `* ${ctx.selfName} ${body}` }
        : err('Do what? Try /me waves');
    case '/loot': {
      const command = parseLootCommand(body, ctx.role);
      if (command.kind === 'none') return { kind: 'none' };
      return command.kind === 'open'
        ? { kind: 'open', target: 'inventory' }
        : { kind: 'loot', command };
    }
    case '/help':
      return { kind: 'open', target: 'help' };
    case '/handouts':
    case '/history': {
      const target = command.toLowerCase() === '/handouts' ? 'handouts' : 'history';
      if (!body) return { kind: 'open', target };
      // `/handouts share` will be the DM's; until it is built it is explained to them and silent for a player.
      return ctx.role === 'dm' ? err(`Only ${command} by itself works for now.`) : { kind: 'none' };
    }
    case '/scene': {
      if (ctx.role !== 'dm') return { kind: 'none' };
      return { kind: 'scene', name: !body || body.toLowerCase() === 'stop' ? null : body };
    }
    case '/sounds':
    case '/campaign': {
      if (ctx.role !== 'dm') return { kind: 'none' };
      if (command.toLowerCase() === '/sounds' && body.toLowerCase() === 'stop')
        return { kind: 'sounds-stop' };
      if (command.toLowerCase() === '/campaign' && body.toLowerCase() === 'map')
        return { kind: 'open', target: 'map' };
      if (body) return err(`Only ${command} by itself works for now.`);
      return { kind: 'open', target: command.toLowerCase() === '/sounds' ? 'sounds' : 'campaign' };
    }
    case '/recall':
      return ctx.role === 'dm' ? { kind: 'recall', query: body } : { kind: 'none' };
    case '/voice': {
      if (ctx.role !== 'dm') return { kind: 'none' };
      const name = rest[0]?.toLowerCase();
      const voices = ctx.voices ?? [];
      if (!name || name === 'stop') return { kind: 'voice', name: 'normal' };
      if (voices.length > 0 && !voices.includes(name)) {
        return err(`No voice called “${name}”. Try: ${voices.join(', ')}`);
      }
      return { kind: 'voice', name };
    }
    default:
      return err(
        command === '/' ? 'Type a command after the slash, e.g. /w' : `Unknown command ${command}.`,
      );
  }
}

/** Commands matching what has been typed so far, for this role. Empty unless it starts with `/`. */
export function commandPalette(input: string, role: Role): CommandInfo[] {
  const typed = input.trimStart();
  if (!typed.startsWith('/')) return [];
  const word = typed.split(/\s+/)[0]!.toLowerCase();
  return COMMANDS.filter((c) => c.roles.includes(role) && c.name.startsWith(word));
}

/** How to style a line: public, a whisper between players, or the DM speaking privately. */
export function lineKind(line: ChatLine, members: Member[]): 'public' | 'whisper' | 'dm-private' {
  if (line.to === undefined) return 'public';
  const sender = members.find((m) => m.userId === line.from.userId);
  return sender?.role === 'dm' ? 'dm-private' : 'whisper';
}
