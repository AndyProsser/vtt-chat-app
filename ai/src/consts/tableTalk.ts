/**
 * Words that put the real world in a tale (0.8.4, Andy 2026-12-11: "Phone rang, carry on" reached chapter 1, the
 * session tale and two character tales). A sentence of a tale that uses one is cut, after the bard has already been
 * asked to leave such things out. Each is something that is never part of a fantasy story and almost always is
 * table talk when it shows up in one: the people playing (the Game Master, the players), their phones and
 * computers, and breaks.
 *
 * Deliberately NOT here, because a sentence about them is usually a real event and cutting it would lose the event:
 * dice, rolls and rules words ("saving throw", "rolled a 3"). The prompt asks the bard to tell those by what they
 * did in the world instead. Also not here: words a fantasy world has too (kettle, snacks, the match, mute).
 *
 * A campaign whose own world has phones or computers (a modern or sci-fi game) keeps them: a word that its memory or
 * the Game Master's notes use is never cut (see `stripTableTalk`).
 */
export const TABLE_TALK_PATTERNS: readonly RegExp[] = [
  /\b(?:tele|smart|cell|mobile[ -]?)?phones?\b/i,
  /\btext(?:ed| messages?)\b/i,
  /\bdoorbell\b/i,
  /\b(?:wi-?fi|internet|broadband|laggy|discord|zoom call|video call)\b/i,
  /\b(?:microphones?|headsets?|laptops?|computers?|webcams?)\b/i,
  /\bon mute\b/i,
  /\b(?:bathroom|toilet|loo|comfort) breaks?\b/i,
  /\b(?:game|dungeon) masters?\b/i,
  /\bGMs?\b/,
  /\bDMs?\b/,
  /\bout[ -]of[ -]character\b/i,
  /\bthe players\b/i,
];
