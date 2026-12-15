import { splitTaleTitle } from '@vtt-chat-app/shared';

import { stripThinking } from '../summarise.js';

/**
 * A session's name is the heading on its tale. The bard is asked for one inside a long prompt and mostly drops it
 * (one tale in eight had a title, 0.8.4), so a tale without one is named by a short call of its own.
 */
const ATTEMPTS = 2;
const MAX_WORDS = 8;
const MAX_CHARS = 80;

export function buildTitlePrompt(tale: string): string {
  return [
    'Name this session of a tabletop role-playing campaign, as you would announce it: two to six words naming a place, a person or the turn of events, such as "The Weeping Anchor". Never name the table, the dice or the date.',
    'Answer with the title alone, on one line.',
    'The tale:',
    tale,
  ].join('\n\n');
}

/** The title in a model's answer, or null when it answered with anything else. */
export function parseTitle(answer: string): string | null {
  const line =
    stripThinking(answer)
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l !== '') ?? '';
  const title = line
    .replace(/^#+\s*/, '')
    .replace(/^[*_"“‘']+/, '')
    .replace(/^title\s*:\s*/i, '')
    .replace(/[*_"”’'.#\s]+$/, '')
    .replace(/^[*_"“‘']+/, '');
  const words = title.split(/\s+/).length;
  if (title.length < 2 || title.length > MAX_CHARS || words > MAX_WORDS || title.endsWith(':'))
    return null;
  return title;
}

/** The tale with a heading: unchanged, and no model asked, when it has one already. */
export async function titleTale(
  ask: (prompt: string) => Promise<string>,
  tale: string,
): Promise<{ text: string; modelCalls: number }> {
  if (splitTaleTitle(tale).title !== null) return { text: tale, modelCalls: 0 };
  const prompt = buildTitlePrompt(tale);
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    const title = parseTitle(await ask(prompt));
    if (title !== null) return { text: `# ${title}\n\n${tale}`, modelCalls: attempt };
  }
  return { text: tale, modelCalls: ATTEMPTS };
}
