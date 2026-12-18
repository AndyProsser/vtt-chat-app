/** The service the public character sheet itself calls; readable without a login when the sheet is public. */
export const CHARACTER_SERVICE_URL =
  'https://character-service.dndbeyond.com/character/v5/character';

/** Be honest about what is asking. */
export const USER_AGENT = 'vtt-chat-app character sync (self-hosted; contact: instance operator)';

export const REQUEST_TIMEOUT_MS = 10_000;

/** D&D Beyond's condition ids (only 1, 3, 6 and 15 are confirmed against a real sheet). */
export const CONDITIONS: Record<number, string> = {
  1: 'blinded',
  2: 'charmed',
  3: 'deafened',
  4: 'exhaustion',
  5: 'frightened',
  6: 'grappled',
  7: 'incapacitated',
  8: 'invisible',
  9: 'paralyzed',
  10: 'petrified',
  11: 'poisoned',
  12: 'prone',
  13: 'restrained',
  14: 'stunned',
  15: 'unconscious',
};

/** Longest feature name, appearance entry and story field kept from a sheet. */
export const STATE_TEXT_MAX = { name: 60, appearance: 80, story: 6000 } as const;

/** Portraits are only fetched from these hosts (and their subdomains). */
export const PORTRAIT_HOSTS = ['dndbeyond.com', 'cursecdn.com'];
