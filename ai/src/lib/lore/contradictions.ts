/**
 * Where two of the DM's sources say different things. One call over what the build would otherwise suggest as notes: the
 * model only points at a pair of numbers, so the two texts the DM is shown are never its own wording of them.
 */
import type { LoreItemBody, LoreSection } from '@vtt-chat-app/shared';

export interface Claim {
  section: LoreSection;
  text: string;
  sourceId: string;
}

type Contradiction = Extract<LoreItemBody, { kind: 'contradiction' }>;

/** As many claims as fit comfortably in one call. */
const MAX_CLAIMS = 120;

function prompt(claims: readonly Claim[]): string {
  return `Below are numbered statements from a Dungeon Master's notes, from several documents.
Find pairs that cannot both be true: a different ruler for the same town, a person both dead and alive, two dates for one event.
Two statements that merely add to each other are not a pair. Do not guess.

Answer with one line per pair and nothing else:
CONFLICT | first number | second number | a few words on what they disagree about
If there are none, answer NONE.

${claims.map((c, i) => `${i + 1}. ${c.text}`).join('\n')}`;
}

export async function findContradictions(
  claims: readonly Claim[],
  ask: (prompt: string) => Promise<string>,
): Promise<Contradiction[]> {
  const asked = claims.slice(0, MAX_CLAIMS);
  if (new Set(asked.map((c) => c.sourceId)).size < 2) return [];
  const out: Contradiction[] = [];
  const used = new Set<Claim>();
  for (const line of (await ask(prompt(asked))).split('\n')) {
    const [tag, a, b, ...about] = line.split('|').map((f) => f.trim());
    if (tag !== 'CONFLICT') continue;
    const first = asked[Number(a) - 1];
    const second = asked[Number(b) - 1];
    if (!first || !second || first.sourceId === second.sourceId) continue;
    if (used.has(first) || used.has(second)) continue;
    used.add(first);
    used.add(second);
    out.push({
      kind: 'contradiction',
      section: first.section,
      about: about.join(' | ') || 'two different versions',
      options: [
        { text: first.text, sourceId: first.sourceId },
        { text: second.text, sourceId: second.sourceId },
      ],
    });
  }
  return out;
}
