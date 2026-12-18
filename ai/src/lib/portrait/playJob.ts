import { chatUtterances, mergeTimeline } from '../chat.js';
import type { JobHandler } from '../jobs/worker.js';
import { mergeTranscripts } from '../merge.js';
import { withScribe, type PortraitJobDeps } from './model.js';
import { parsePortraitAnswer } from './parse.js';
import { buildPlayPrompt } from './prompts.js';
import { freshSuggestions, sameLine, type PortraitLine } from './rules.js';
import type { PortraitCharacter } from './store.js';

const MAX_NEW_TRAITS = 3;

/**
 * Looks at what each character did, from the scribe's notes and never from a tale, which the bard is allowed to invent.
 * The model says which habits it sees; the counting of sessions is done here.
 */
export function createPortraitPlayHandler(deps: PortraitJobDeps): JobHandler {
  const now = deps.now ?? Date.now;

  /** Who played: each player who spoke or typed, as the character of theirs the transcript names. */
  async function whoPlayed(
    campaignId: string,
    recordingId: string,
    startedAt: number,
  ): Promise<PortraitCharacter[]> {
    const lines = mergeTimeline(
      mergeTranscripts(await deps.records.listTranscripts(recordingId)),
      chatUtterances(await deps.records.listRecordingEvents(recordingId), startedAt),
    );
    const players = new Set(await deps.records.playerIds(campaignId));
    const spokeAs = new Map<string, string>();
    for (const l of lines) if (players.has(l.speaker.id)) spokeAs.set(l.speaker.id, l.speaker.name);
    const characters = await deps.portraits.campaignCharacters(campaignId);
    return [...spokeAs].flatMap(([userId, name]) => {
      const theirs = characters.filter((c) => c.userId === userId);
      // Under another name (a display name), only someone with one character can be told apart.
      return theirs.find((c) => c.name === name) ?? (theirs.length === 1 ? theirs : []);
    });
  }

  return {
    run: async (job) => {
      const recording = job.recordingId
        ? await deps.records.getRecording(job.recordingId)
        : undefined;
      if (recording?.status !== 'processed') return;
      const notes = await deps.records.getSummary(recording.id, 'notes', '');
      if (!notes) return;
      const played = await whoPlayed(recording.campaignId, recording.id, recording.startedAt);
      if (played.length === 0) return;
      const seen: string[] = [];
      await withScribe(deps, job, async (ask) => {
        for (const character of played) {
          const lines = await deps.portraits.lines(character.id);
          const habits: PortraitLine[] = lines.filter((l) => l.source === 'play' && !l.removed);
          const answer = parsePortraitAnswer(
            await ask(
              buildPlayPrompt(
                character,
                habits.map((h) => h.text),
                notes.text,
              ),
            ),
          );
          for (const n of answer.seen) {
            const habit = habits[Number(n) - 1];
            if (habit) seen.push(habit.id);
          }
          const suggested = answer.lines.slice(0, MAX_NEW_TRAITS);
          // Suggested again in other words than the number: the same sighting, not a new line.
          for (const habit of habits)
            if (suggested.some((s) => sameLine(s, habit.text))) seen.push(habit.id);
          for (const text of freshSuggestions(suggested, lines)) {
            const line = await deps.portraits.addLine({
              characterId: character.id,
              text,
              source: 'play',
              at: now(),
            });
            seen.push(line.id);
          }
        }
      });
      // Replaces what this recording said before, so a reprocess never counts a session twice.
      await deps.portraits.setSightings(recording.id, [...new Set(seen)]);
    },
  };
}
