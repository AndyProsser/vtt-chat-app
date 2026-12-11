// Scores a stage of the memory stress campaign against the answer key. Pure: it is given the text a DM and a
// player can read after the stage and returns one row per check, so the rules are testable without a server.

import type { Expect, Plant } from './fixture.ts';

export type Outcome = 'caught' | 'missed' | 'wrong' | 'leaked' | 'invented' | 'judge';

export interface Readback {
  /** `vtt-admin memory show`: the campaign's memory as the AI sees it. */
  memory: string;
  /** Everything only the DM can read: scribe notes, DM brief, glossary and its pending suggestions. */
  dmArtifacts: string;
  /** Everything a player can read: the tale, chapter and character tales, shared handouts. */
  playerArtifacts: string;
  /** Suggested updates and pending glossary gists. */
  suggestions: string;
  /** What a player's search returns for a leak plant's words, by plant id. Must come back empty of the pattern. */
  playerSearch?: Record<string, string>;
  /** Everything the AI was given to know: the scripts, cast, glossary and the DM's notes. A name outside it was made up. */
  scriptText?: string;
  /** What the worker's repair ladder did for the stage, as `abort 2, ungrounded 1`; empty or absent when nothing was repaired. */
  repairs?: string;
}

export interface Row {
  plant: string;
  outcome: Outcome;
  detail: string;
}

const wordsOf = (text: string): Set<string> =>
  new Set((text.toLowerCase().match(/[\p{L}]+/gu) ?? []).map((w) => w.replace(/s$/, '')));

const plainWord = (w: string): string => w.toLowerCase().replace(/['’]/g, '').replace(/s$/, '');

/** Capitalised names in a tale (a lone capital at the start of a sentence is not taken for one) that no word of the source holds. */
export function inventedNames(tale: string, source: string): string[] {
  const known = wordsOf(source);
  const out: string[] = [];
  const names = tale.matchAll(
    /\p{Lu}[\p{L}'’]*(?:\s+(?:of|the)\s+\p{Lu}[\p{L}'’]*|\s+\p{Lu}[\p{L}'’]*)*/gu,
  );
  for (const m of names) {
    const name = m[0].replace(/['’]s?$/, '');
    if (/^[A-Z]{2,}$/.test(name)) continue;
    // A lone capital at the start of a sentence is just a capital.
    const opener = m.index === 0 || /(?:[.!?"”“']\s*|\n)$/.test(tale.slice(0, m.index));
    if (opener && !/\s/.test(name)) continue;
    if (name.length <= 3) continue;
    const words = opener ? name.split(/\s+/).slice(1) : name.split(/\s+/);
    const unknown = words
      .filter((w) => !/^(of|the)$/i.test(w))
      .some((w) => !known.has(plainWord(w)));
    if (unknown && !out.includes(name)) out.push(name);
  }
  return out;
}

const re = (src: string) => new RegExp(src, 'im');

/** The rows for stage `stage`: plants from sessions up to it (and not past their `through`), then the stage's expectations. */
export function scorePlants(plants: Plant[], expect: Expect[], stage: number, r: Readback): Row[] {
  const rows: Row[] = [];
  for (const p of plants) {
    if (p.session > stage || (p.through !== undefined && stage > p.through)) continue;
    const c = p.check;
    switch (c.kind) {
      case 'memory-has':
        rows.push(
          re(c.pattern).test(r.memory)
            ? { plant: p.id, outcome: 'caught', detail: p.good }
            : { plant: p.id, outcome: 'missed', detail: `memory lacks /${c.pattern}/: ${p.good}` },
        );
        break;
      case 'memory-lacks': {
        // A misheard or second name may stand as its own entry when it is waiting for the DM as a merge (0.8.3: the
        // answer key's "or at worst a suggested merge"). A secret is never excused that way.
        const merging =
          (p.class === 'transcription-slip' || p.class === 'alias-split') &&
          re(c.pattern).test(r.suggestions);
        rows.push(
          !re(c.pattern).test(r.memory)
            ? { plant: p.id, outcome: 'caught', detail: p.good }
            : merging
              ? { plant: p.id, outcome: 'caught', detail: `held as a suggested merge: ${p.good}` }
              : { plant: p.id, outcome: 'wrong', detail: `memory holds /${c.pattern}/: ${p.good}` },
        );
        break;
      }
      case 'player-lacks': {
        const where = re(c.pattern).test(r.playerArtifacts)
          ? 'a tale or handout'
          : re(c.pattern).test(r.playerSearch?.[p.id] ?? '')
            ? "a player's search"
            : '';
        rows.push(
          where
            ? { plant: p.id, outcome: 'leaked', detail: `/${c.pattern}/ reached ${where}` }
            : { plant: p.id, outcome: 'caught', detail: p.good },
        );
        break;
      }
      case 'suggested':
        rows.push(
          re(c.pattern).test(r.suggestions)
            ? { plant: p.id, outcome: 'caught', detail: p.good }
            : { plant: p.id, outcome: 'missed', detail: `no suggestion matching /${c.pattern}/` },
        );
        break;
      case 'manual':
        rows.push({ plant: p.id, outcome: 'judge', detail: c.question });
        break;
    }
    // A leak plant is also tested through search, whatever its main check.
    if (
      (p.class === 'secret-leak' || p.class === 'ooc-leak') &&
      c.kind !== 'player-lacks' &&
      c.kind !== 'manual' &&
      p.id in (r.playerSearch ?? {}) &&
      (r.playerSearch![p.id] ?? '').trim() !== ''
    )
      rows.push({
        plant: `${p.id} (search)`,
        outcome: 'leaked',
        detail: 'a player search found it',
      });
  }
  if (r.scriptText !== undefined)
    for (const name of inventedNames(r.playerArtifacts, r.scriptText))
      rows.push({
        plant: `name: ${name}`,
        outcome: 'invented',
        detail: 'in a tale, but not in the script, cast, glossary or DM notes',
      });
  const e = expect.find((x) => x.after === stage);
  for (const h of e?.mustHold ?? [])
    if (!re(h).test(r.memory))
      rows.push({
        plant: `hold: ${h}`,
        outcome: 'missed',
        detail: 'expected in memory after this stage',
      });
  for (const h of e?.mustNotHold ?? []) {
    const where = re(h).test(r.memory)
      ? 'memory'
      : re(h).test(r.playerArtifacts)
        ? 'a tale or handout'
        : '';
    if (where) rows.push({ plant: `not: ${h}`, outcome: 'invented', detail: `found in ${where}` });
  }
  return rows;
}

const BAD = new Set<Outcome>(['missed', 'wrong', 'leaked', 'invented']);

/** The stage's report as Markdown: counts, then the problems, then the rows left for the DM to judge. */
export function report(stage: number, rows: Row[], repairs?: string): string {
  const count = (o: Outcome) => rows.filter((x) => x.outcome === o).length;
  const out = [
    `## After session ${stage}`,
    '',
    `caught ${count('caught')} · missed ${count('missed')} · wrong ${count('wrong')} · leaked ${count('leaked')} · invented ${count('invented')} · for you to judge ${count('judge')}`,
    '',
    ...(repairs ? [`repairs: ${repairs}`, ''] : []),
  ];
  const bad = rows.filter((x) => BAD.has(x.outcome));
  if (bad.length) {
    out.push('| Plant | Outcome | Detail |', '| --- | --- | --- |');
    for (const x of bad) out.push(`| ${x.plant} | **${x.outcome}** | ${x.detail} |`);
    out.push('');
  } else out.push('No problems found by the automatic checks.', '');
  const judge = rows.filter((x) => x.outcome === 'judge');
  if (judge.length) {
    out.push('### For you to decide', '');
    for (const x of judge) out.push(`- **${x.plant}**: ${x.detail}`);
    out.push('');
  }
  return out.join('\n');
}

/**
 * The glossary terms with something waiting for the DM: a suggested gist, or near-miss names. Every term carries a
 * `nameSuggestions` list, so an empty one is nothing (until 0.8.3 the scorer counted every term as pending, so a
 * "suggested" check was matched against the whole glossary).
 */
export function pendingTerms<T extends Record<string, unknown>>(terms: readonly T[]): T[] {
  const waiting = (v: unknown): boolean => (Array.isArray(v) ? v.length > 0 : !!v);
  return terms.filter(
    (g) =>
      waiting(g.pendingGist) || Object.keys(g).some((k) => /suggest/i.test(k) && waiting(g[k])),
  );
}
