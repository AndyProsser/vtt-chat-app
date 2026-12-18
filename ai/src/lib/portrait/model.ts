import type { LlmUsage } from '../../consts/claude.js';
import type { Job } from '../../types/index.js';
import { buildJobProviders, type ProviderDeps } from '../providers/fromSettings.js';
import type { RecordsStore } from '../records/recordsStore.js';
import { stripThinking } from '../summarise.js';
import type { PortraitStore } from './store.js';

export interface PortraitJobDeps {
  records: Pick<
    RecordsStore,
    | 'getRecording'
    | 'getAiSettings'
    | 'getSummary'
    | 'listTranscripts'
    | 'listRecordingEvents'
    | 'playerIds'
    | 'addJobUsage'
  >;
  portraits: PortraitStore;
  localGenerate: ProviderDeps['localGenerate'];
  /** Waits while a table records, when the operator asked for that. */
  gate?: () => Promise<void>;
  env?: ProviderDeps['env'];
  now?: () => number;
  log?: (message: string) => void;
}

/** The scribe's model, wherever the operator put it, with what it used recorded against the job. */
export async function withScribe(
  deps: PortraitJobDeps,
  job: Job,
  work: (ask: (prompt: string) => Promise<string>) => Promise<void>,
): Promise<void> {
  let used: LlmUsage | undefined;
  const providers = buildJobProviders(await deps.records.getAiSettings(), {
    localTranscribe: () => async () => [],
    localGenerate: deps.localGenerate,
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
  try {
    await work(async (prompt) => {
      await deps.gate?.();
      return stripThinking(await providers.generate.call(prompt));
    });
  } finally {
    if (used) await deps.records.addJobUsage(job.id, used);
  }
}
