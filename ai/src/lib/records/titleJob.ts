import { splitTaleTitle } from '@vtt-chat-app/shared';

import type { LlmUsage } from '../../consts/claude.js';
import type { Job } from '../../types/index.js';
import type { JobHandler } from '../jobs/worker.js';
import { buildJobProviders, type ProviderDeps } from '../providers/fromSettings.js';
import { NO_SPEECH_TEXT } from './briefLinks.js';
import type { RecordsStore } from './recordsStore.js';
import { titleTale } from './taleTitle.js';

/** Titles one already-processed session (`vtt-admin recording title`): the tale's words are not touched. */
export const TITLE_TALE_JOB = 'title-tale';

export interface TitleTaleDeps {
  records: Pick<
    RecordsStore,
    'getRecording' | 'getAiSettings' | 'getSummary' | 'putSummary' | 'addJobUsage'
  >;
  localGenerate: ProviderDeps['localGenerate'];
  localStory?: ProviderDeps['localStory'];
  /** Waits while a table records, when the operator asked for that. */
  gate?: () => Promise<void>;
  env?: ProviderDeps['env'];
  log?: (message: string) => void;
}

export function createTitleTaleHandler(deps: TitleTaleDeps): JobHandler {
  const log = deps.log ?? (() => undefined);
  return {
    run: async (job: Job) => {
      const id = job.recordingId;
      if (!id) return;
      // Only a finished session: a job still to run (or running) writes its own title.
      if ((await deps.records.getRecording(id))?.status !== 'processed') return;
      const tale = await deps.records.getSummary(id, 'session', '');
      if (!tale || tale.text === NO_SPEECH_TEXT || splitTaleTitle(tale.text).title !== null) return;
      let used: LlmUsage | undefined;
      const providers = buildJobProviders(await deps.records.getAiSettings(), {
        localTranscribe: () => async () => [],
        localGenerate: deps.localGenerate,
        ...(deps.localStory ? { localStory: deps.localStory } : {}),
        ...(deps.env ? { env: deps.env } : {}),
        onUsage: (u) => {
          used = {
            model: u.model,
            inputTokens: (used?.inputTokens ?? 0) + u.inputTokens,
            outputTokens: (used?.outputTokens ?? 0) + u.outputTokens,
            calls: (used?.calls ?? 0) + 1,
            ...(u.costUsd !== undefined ? { costUsd: (used?.costUsd ?? 0) + u.costUsd } : {}),
          };
        },
      });
      const done = await titleTale(async (prompt) => {
        await deps.gate?.();
        return providers.story.call(prompt);
      }, tale.text);
      if (used) await deps.records.addJobUsage(job.id, used);
      if (done.text === tale.text) {
        log(`${id}: the model gave no usable title`);
        return;
      }
      await deps.records.putSummary({
        ...tale,
        text: done.text,
        modelCalls: tale.modelCalls + done.modelCalls,
      });
      log(`${id}: titled`);
    },
  };
}
