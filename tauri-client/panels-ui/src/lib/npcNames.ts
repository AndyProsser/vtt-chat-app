import { CHAT_LANGUAGES, findChatLanguage, type ChatSuggestion } from '@vtt-chat-app/shared';

/** An NPC the DM has spoken as on this computer, for this table (Outlook-style: the ones you use come back first). */
export interface NpcName {
  name: string;
  /** The language last spoken in (a language key); none for Common. */
  lang?: string;
  /** When it was last used (epoch ms). */
  at: number;
  /** Offered because the campaign's memory knows this person, not because the DM spoke as them here. */
  met?: boolean;
}

/** A suggestion for a remembered name; `forget` is the name to drop when its X is pressed. */
export type NpcSuggestion = ChatSuggestion & { forget?: string };

const MAX_NAMES = 100;
const SHOWN = 8;
const key = (campaignId: string) => `vtt.npcNames.${campaignId}`;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** This table's remembered names, most recent first. Junk in storage reads as an empty list. */
export function loadNpcNames(campaignId: string): NpcName[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key(campaignId)) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(
        (n): n is NpcName =>
          typeof n === 'object' &&
          n !== null &&
          typeof (n as NpcName).name === 'string' &&
          (n as NpcName).name.trim() !== '' &&
          typeof (n as NpcName).at === 'number',
      )
      .map((n) => ({
        name: n.name,
        ...(typeof n.lang === 'string' && n.lang !== '' ? { lang: n.lang } : {}),
        at: n.at,
      }))
      .sort((a, b) => b.at - a.at)
      .slice(0, MAX_NAMES);
  } catch {
    return [];
  }
}

function save(campaignId: string, names: NpcName[]): NpcName[] {
  try {
    localStorage.setItem(key(campaignId), JSON.stringify(names));
  } catch {
    /* kept for this session only */
  }
  return names;
}

/**
 * Remembers that the DM spoke as `name`, now. A name is kept once whatever its case (the newest spelling wins); its language
 * is the one last spoken in, and an action line (which has none) leaves it as it was. The oldest names drop past 100.
 */
export function rememberNpc(
  campaignId: string,
  name: string,
  lang: string | undefined,
  now: number = Date.now(),
): NpcName[] {
  const clean = name.trim();
  const before = loadNpcNames(campaignId);
  if (clean === '') return before;
  const previous = before.find((n) => same(n.name, clean));
  const language = lang ?? previous?.lang;
  const next: NpcName = { name: clean, ...(language ? { lang: language } : {}), at: now };
  return save(
    campaignId,
    [next, ...before.filter((n) => !same(n.name, clean))].slice(0, MAX_NAMES),
  );
}

/**
 * The people the campaign's memory has met (0.8.2), after the names the DM has spoken as: a person is offered once, in
 * the spelling already remembered here, so a character the sessions taught can be picked before the DM ever played them.
 */
export function withPeopleMet(spoken: readonly NpcName[], met: readonly string[]): NpcName[] {
  const have = new Set(spoken.map((n) => n.name.trim().toLowerCase()));
  const extra: NpcName[] = [];
  for (const name of [...met].sort((a, b) => a.localeCompare(b))) {
    const key = name.trim().toLowerCase();
    if (key === '' || have.has(key)) continue;
    have.add(key);
    extra.push({ name: name.trim(), at: 0, met: true });
  }
  return [...spoken, ...extra];
}

/** Drops one name (the X beside it). */
export function forgetNpc(campaignId: string, name: string): NpcName[] {
  return save(
    campaignId,
    loadNpcNames(campaignId).filter((n) => !same(n.name, name)),
  );
}

/**
 * The remembered names to offer while `/npc` (or `/npc do`) is being typed, before the words in quotes begin. A language the DM
 * already typed is kept; otherwise the language last used for that name is filled in. Picking one ends the line with an opening
 * quote, ready for the words.
 */
export function npcNameSuggestions(input: string, names: readonly NpcName[]): NpcSuggestion[] {
  const head = /^\/npc(?:-(say|do))?\s+/i.exec(input);
  if (!head || names.length === 0) return [];
  let rest = input.slice(head[0].length);
  if (rest.includes('"')) return [];
  // `/npc-do` is an action; so is the older `/npc do`. Either way the line is offered back as the new, clear spelling.
  let action = head[1]?.toLowerCase() === 'do';
  if (!head[1]) {
    const old = /^do\s+/i.exec(rest);
    if (old) {
      action = true;
      rest = rest.slice(old[0].length);
    }
  }
  // A language typed first (one to three words, then a space), as the parser reads it.
  let typedLanguage = '';
  if (!action) {
    for (let n = 3; n >= 1; n -= 1) {
      const lead = new RegExp(`^(?:\\S+\\s+){${n}}`).exec(rest)?.[0];
      if (lead && findChatLanguage(lead.trim())) {
        typedLanguage = lead;
        rest = rest.slice(lead.length);
        break;
      }
    }
  }
  const prefix = rest.toLowerCase();
  return names
    .filter((n) => n.name.toLowerCase().startsWith(prefix))
    .slice(0, SHOWN)
    .map((n) => {
      const remembered = CHAT_LANGUAGES.find((l) => l.key === n.lang)?.name;
      const language = action ? '' : typedLanguage || (remembered ? `${remembered} ` : '');
      return {
        label: n.name,
        insert: `/npc-${action ? 'do' : 'say'} ${language}${n.name} "`,
        description: action
          ? 'An action'
          : remembered && !typedLanguage
            ? remembered
            : n.met
              ? 'Met in a session'
              : 'Spoken before',
        ...(n.met ? {} : { forget: n.name }),
      };
    });
}
