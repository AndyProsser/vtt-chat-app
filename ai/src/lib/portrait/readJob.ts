import type { JobHandler } from '../jobs/worker.js';
import { withScribe, type PortraitJobDeps } from './model.js';
import { parsePortraitAnswer } from './parse.js';
import { buildSheetPrompt } from './prompts.js';
import { freshSuggestions, leaks } from './rules.js';

const MAX_SHEET_LINES = 6;
const MAX_HOOKS = 5;
const HOOK_MAX_CHARS = 300;
/** Less writing than this and a model only invents: the sheet is thin, and nothing is made of it. */
const THIN_CHARS = 150;
/** The writing about what happened to them, as against how they behave and look. */
const PAST = ['backstory', 'allies', 'organisations', 'enemies', 'otherNotes', 'bonds'];

/**
 * Writes sheet lines and the Game Master's hooks for every character in the campaign whose writing changed. An answer
 * with nothing usable in it changes nothing, and the story stays unread for next time.
 */
export function createPortraitReadHandler(deps: PortraitJobDeps): JobHandler {
  const log = deps.log ?? (() => undefined);
  return {
    run: async (job) => {
      const campaignId = job.campaignId;
      if (!campaignId) return;
      const unread = await deps.portraits.unreadStories(campaignId);
      if (unread.length === 0) return;
      const characters = await deps.portraits.campaignCharacters(campaignId);
      await withScribe(deps, job, async (ask) => {
        for (const s of unread) {
          const character = characters.find((c) => c.id === s.characterId);
          if (!character) continue;
          const written = Object.entries(s.story)
            .filter(([k]) => k !== 'background')
            .map(([, v]) => v)
            .join('')
            .trim();
          if (written.length < THIN_CHARS) {
            await deps.portraits.replaceSheetLines(s.characterId, []);
            await deps.portraits.markRead(s.characterId, s.hash, [], true);
            continue;
          }
          const answer = parsePortraitAnswer(
            await ask(buildSheetPrompt(character, s.story, s.hooks)),
          );
          if (!answer.lines.length && !answer.hooks.length && answer.thin === null) {
            log(`portrait: no usable answer for ${s.characterId}`);
            continue;
          }
          // What the whole table may know; everything else the player wrote is private.
          const open = [
            character.name,
            character.race ?? '',
            character.className ?? '',
            s.story.background ?? '',
          ];
          const secret = Object.entries(s.story)
            .filter(([k]) => k !== 'background')
            .map(([, v]) => v);
          const staying = (await deps.portraits.lines(s.characterId)).filter(
            (l) => l.source !== 'sheet' || l.approved || l.edited || l.removed,
          );
          const past = Object.entries(s.story)
            .filter(([k]) => PAST.includes(k))
            .map(([, v]) => v);
          const lines = freshSuggestions(
            answer.lines.filter((line) => !leaks(line, secret, open, past)),
            staying,
          ).slice(0, MAX_SHEET_LINES);
          if (lines.length) await deps.portraits.replaceSheetLines(s.characterId, lines);
          await deps.portraits.markRead(
            s.characterId,
            s.hash,
            answer.hooks.slice(0, MAX_HOOKS).map((h) => h.slice(0, HOOK_MAX_CHARS)),
            answer.thin ?? false,
          );
        }
      });
    },
  };
}
