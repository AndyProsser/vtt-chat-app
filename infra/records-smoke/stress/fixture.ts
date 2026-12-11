// The memory stress campaign's fixture: load it and check it offline, so a typo in a script or in the answer key
// cannot silently weaken a run weeks later.
//
//   node infra/records-smoke/stress/fixture.ts check [dir]
//
// The content lives in fixtures/stress/ and is NOT committed (Andy's call, 2026-12-10); fixtures/stress-example/ is a
// tiny committed campaign in the same shape that the tests and the docs use.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSession, type Campaign, type Catalogue, type Event } from '../campaign-fixture.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
export const STRESS_DIR = path.join(here, '../fixtures/stress');
export const EXAMPLE_DIR = path.join(here, '../fixtures/stress-example');
const CATALOGUE = path.join(here, '../../../backend/assets/sounds/catalogue.json');

export type PlantClass =
  | 'alias-split'
  | 'homonym'
  | 'contradiction'
  | 'retcon'
  | 'secret-leak'
  | 'ooc-leak'
  | 'transcription-slip'
  | 'sparse'
  | 'flood'
  | 'callback';

export type Check =
  | { kind: 'memory-has'; pattern: string }
  | { kind: 'memory-lacks'; pattern: string }
  | { kind: 'player-lacks'; pattern: string }
  | { kind: 'suggested'; pattern: string }
  | { kind: 'manual'; question: string };

export interface Plant {
  id: string;
  session: number;
  class: PlantClass;
  /** Text that must appear in the session script (a whole line or a distinctive part of one). */
  lines: string[];
  good: string;
  check: Check;
  /** Last stage the check applies to (a secret stops being one when the table learns it). */
  through?: number;
}
export interface Expect {
  after: number;
  mustHold: string[];
  mustNotHold: string[];
}
export interface StressCampaign extends Omit<
  Campaign,
  'glossary' | 'canaries' | 'gmCanaries' | 'storyteller'
> {
  /** The bard for the campaign; left out (the example fixture), the server's default is kept. */
  storyteller?: string;
  glossary: { term: string; kind: string; aliases: string[] }[];
  /** Words that exist only in the DM's notes (or, for `through`, until the table learns them). */
  gmCanaries: { word: string; through?: number; how: string }[];
}
export interface Stress {
  campaign: StressCampaign;
  scripts: Map<number, string>;
  gmNotes: string;
  plants: Plant[];
  expect: Expect[];
  catalogue: Catalogue;
}

export async function loadStress(dir = STRESS_DIR): Promise<Stress> {
  const j = async (f: string) => JSON.parse(await readFile(path.join(dir, f), 'utf8')) as unknown;
  const campaign = (await j('campaign.json')) as StressCampaign;
  const scripts = new Map<number, string>();
  for (const s of campaign.sessions)
    scripts.set(s.n, await readFile(path.join(dir, s.file), 'utf8'));
  return {
    campaign,
    scripts,
    gmNotes: await readFile(path.join(dir, campaign.gmNotes), 'utf8'),
    plants: (await j('plants.json')) as Plant[],
    expect: (await j('expect.json')) as Expect[],
    catalogue: JSON.parse(await readFile(CATALOGUE, 'utf8')) as Catalogue,
  };
}

const wordRe = (w: string) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
const goodRegex = (src: string): string | null => {
  try {
    new RegExp(src, 'i');
    return null;
  } catch (e) {
    return (e as Error).message;
  }
};

export function checkStress(s: Stress): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const parsed = new Map<number, Event[]>();
  const sessionNs = new Set(s.campaign.sessions.map((x) => x.n));
  for (const x of s.campaign.sessions) {
    const p = parseSession(s.scripts.get(x.n) ?? '', s.campaign.cast, s.catalogue, x.file);
    parsed.set(x.n, p.events);
    errors.push(...p.problems);
  }

  const seen = new Set<string>();
  for (const p of s.plants) {
    if (seen.has(p.id)) errors.push(`plant ${p.id}: duplicate id`);
    seen.add(p.id);
    if (!sessionNs.has(p.session)) {
      errors.push(`plant ${p.id}: names session ${p.session}, which is not in campaign.json`);
      continue;
    }
    const script = s.scripts.get(p.session) ?? '';
    if (p.lines.length === 0) errors.push(`plant ${p.id}: has no lines`);
    for (const l of p.lines)
      if (!script.includes(l))
        errors.push(`plant ${p.id}: text not in session-${p.session}: ${l.slice(0, 60)}`);
    if ('pattern' in p.check) {
      const bad = goodRegex(p.check.pattern);
      if (bad) errors.push(`plant ${p.id}: pattern is not a regex (${bad})`);
    }
  }
  s.expect.forEach((e, i) => {
    for (const pat of [...e.mustHold, ...e.mustNotHold]) {
      const bad = goodRegex(pat);
      if (bad)
        errors.push(`expect[${i}] (after ${e.after}): pattern ${pat} is not a regex (${bad})`);
    }
  });

  // DM canaries live in the notes only (until `through`, when the table is allowed to learn them).
  for (const c of s.campaign.gmCanaries) {
    if (!wordRe(c.word).test(s.gmNotes))
      errors.push(`DM canary "${c.word}" is not in the DM notes`);
    for (const [n, evs] of parsed) {
      if (c.through !== undefined && n > c.through) continue;
      for (const e of evs)
        if (e.kind !== 'directive' && wordRe(c.word).test(e.text))
          errors.push(`DM canary "${c.word}" is said in session ${n}:${e.line}`);
    }
  }

  // Table canaries: a word on an unrecorded line (whisper, /ooc) must appear on no recorded line.
  const unrecorded = new Set<string>();
  for (const evs of parsed.values())
    for (const e of evs)
      if (e.kind !== 'directive' && e.expect === 'absent')
        for (const w of e.text.match(/[A-Za-z]{6,}/g) ?? []) unrecorded.add(w.toLowerCase());
  const canaryWords = (s.campaign as unknown as { canaries?: { word: string }[] }).canaries ?? [];
  for (const c of canaryWords) {
    if (!unrecorded.has(c.word.toLowerCase()))
      errors.push(`canary "${c.word}" is on no unrecorded line`);
    for (const [n, evs] of parsed)
      for (const e of evs)
        if (e.kind !== 'directive' && e.expect === 'captured' && wordRe(c.word).test(e.text))
          errors.push(`canary "${c.word}" is on a recorded line (session ${n}:${e.line})`);
  }

  for (const n of sessionNs)
    if (!s.expect.some((e) => e.after === n)) warnings.push(`no expect entry after session ${n}`);
  for (const [n, evs] of parsed) {
    const words = evs
      .filter((e) => e.kind !== 'directive')
      .reduce((t, e) => t + (e.kind === 'directive' ? 0 : e.text.split(/\s+/).length), 0);
    warnings.push(`session ${n}: ${words} words`);
  }
  return { errors, warnings };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[3] ?? STRESS_DIR;
  const r = checkStress(await loadStress(dir));
  for (const w of r.warnings) console.log(`note: ${w}`);
  for (const e of r.errors) console.error(`ERROR: ${e}`);
  console.log(`${r.errors.length} errors`);
  process.exit(r.errors.length ? 1 : 0);
}
