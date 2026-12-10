// Makes a staged session longer, to find where the records pipeline starts to strain on real-length sessions
// (a weekly table runs 3 to 4 hours, 25,000 words or more; the staged scripts are 1,500 to 2,500).
//
// It only ever INSERTS between the script's own events, so every plant line, scene and directive stays intact and in
// order. The filler is what a long table really contains: dice and rules talk, turn-taking, side conversations,
// "wait, what was that?" and a return to a scene the party already left. It is spoken by the cast, names nothing the
// cast does not already have, and invents no story, so the scorer's "invented name" check stays meaningful. It is
// seeded, so a run can be repeated.

import type { Event } from '../campaign-fixture.ts';

/** The most a session may be stretched; 25 is about a real session, the rest is for finding the limit. */
export const MAX_LENGTH = 50;

export function parseLength(raw: string | undefined): number {
  if (raw === undefined) return 1;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > MAX_LENGTH)
    throw new Error(`--length must be a whole number from 1 to ${MAX_LENGTH}`);
  return n;
}

/** Small seeded generator (mulberry32): the same seed always pads the same way. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Each template is one line. {p} is another player, {n} a die roll, {m} a small number.
const PLAYER_LINES = [
  'I rolled a {n}, does that hit?',
  'Hang on, is that a bonus action or a full action?',
  'Wait, who has the rope? I thought {p} picked it up.',
  'Sorry, I missed that, can you say it again?',
  'I will check my sheet. Give me a second.',
  'That is a {n} plus {m}, so {t}.',
  'Does the high ground give me advantage here?',
  'I would like to look around the room properly before we go on.',
  'Can I take a short rest first? I am nearly out of hit points.',
  '{p}, you are up, stop eating.',
  'Okay, okay. What are we actually trying to do right now?',
  'I think we should split the watch. {p}, you take the first one.',
  'Is it still raining? I cannot remember if we said.',
  'Do I need to roll for that or can I just do it?',
  'Ha, that is exactly what I would do.',
  'I want to check the door for traps before anyone touches it.',
  'Sorry, my dog was barking, what did I miss?',
  'Let us not split the party. Last time that went badly.',
  'Roll a perception check, I want to see what we notice.',
  'I write that down in my notes so we do not forget.',
];
const DM_LINES = [
  'Okay, give me a moment, I am looking at my notes.',
  'Roll for it. Add your modifier.',
  'That is a {n}. It hits, but only just.',
  'That misses. The attack glances off.',
  '{p}, it is your turn. What do you do?',
  'You have been at this a while. Do you want to carry on or call it for tonight?',
  'Let me describe the room again, since a few of you were not listening.',
  'Nobody is in a hurry. Take your time and talk it over.',
  'You can try that, but it is risky. Are you sure?',
  'Make a saving throw. Difficulty {m}.',
  'Right, who is next in the order?',
  'Fair question. Yes, you can, it costs you a bonus action.',
  'Good idea. Roll for it and we will see.',
  'The sun is going down and the street is quiet. What now?',
  'I will let that one slide. Carry on.',
  'Ten minutes pass and nothing happens.',
];
const SIDE_LINES = [
  'Did anyone watch the match last night?',
  'I need to refill my drink, back in a minute.',
  'Can we have a break soon? I need a stretch.',
  'Who is bringing the snacks next week?',
  'Someone is on mute, I can hear a kettle.',
  'My internet is a bit laggy, tell me if I drop out.',
  'Sorry, that was my phone, carry on.',
  'Same time next week? I might be late.',
];

function line(r: () => number, who: string, dm: string, players: string[]): string {
  const pool = r() < 0.08 ? SIDE_LINES : who === dm ? DM_LINES : PLAYER_LINES;
  const tpl = pool[Math.floor(r() * pool.length)]!;
  const others = players.filter((p) => p !== who);
  const p = others[Math.floor(r() * others.length)] ?? who;
  const n = 1 + Math.floor(r() * 20);
  const m = 1 + Math.floor(r() * 12);
  return tpl
    .replace('{p}', p)
    .replace('{n}', String(n))
    .replace('{m}', String(m))
    .replace('{t}', n + m >= 12 ? 'that hits' : 'that misses');
}

const wordsIn = (e: Event): number => (e.kind === 'directive' ? 0 : e.text.split(/\s+/).length);

export function padSession(
  events: Event[],
  factor: number,
  dm: string,
  players: string[],
  seed: number,
): Event[] {
  if (factor <= 1) return events;
  const r = rng(seed);
  const hasStop =
    events.at(-1)?.kind === 'directive' && (events.at(-1) as { name: string }).name === 'stop';
  const lastSlot = hasStop ? events.length - 1 : events.length;
  if (lastSlot < 1) return events;
  const scenes = [
    ...new Set(
      events.flatMap((e) => (e.kind === 'directive' && e.name === 'scene' ? [e.arg] : [])),
    ),
  ];
  const speakers = [dm, ...players];
  let want = events.reduce((n, e) => n + wordsIn(e), 0) * (factor - 1);

  // Filler arrives in runs of a few lines, each dropped into a random gap, so it is spread through the session.
  const runs: { slot: number; at: number; events: Event[] }[] = [];
  while (want > 0) {
    const size = 3 + Math.floor(r() * 10);
    const run: Event[] = [];
    // Now and then the table goes back to a place it has already been (never a new one).
    if (scenes.length > 0 && r() < 0.04)
      run.push({
        kind: 'directive',
        name: 'scene',
        arg: scenes[Math.floor(r() * scenes.length)]!,
        line: 0,
      });
    for (let i = 0; i < size; i++) {
      const who = speakers[Math.floor(r() * speakers.length)]!;
      const text = line(r, who, dm, players);
      run.push({ kind: 'say', who, text, expect: 'captured', over: false, line: 0 });
      want -= text.split(/\s+/).length;
    }
    runs.push({ slot: 1 + Math.floor(r() * lastSlot), at: runs.length, events: run });
  }
  runs.sort((a, b) => a.slot - b.slot || a.at - b.at);

  const out: Event[] = [];
  let k = 0;
  for (let i = 0; i <= events.length; i++) {
    while (k < runs.length && runs[k]!.slot === i) out.push(...runs[k++]!.events);
    if (i < events.length) out.push(events[i]!);
  }
  return out;
}
