/**
 * The models of the repair ladder as the worker configures them (the 0.8.3 design): the primary model first, then the
 * operator's `OLLAMA_FALLBACK_MODELS` (a comma list), one rung each. Nothing here is a DM setting.
 */

import type { Sampling } from '../../consts/index.js';
import type { GenerateText } from '../../types/index.js';
import type { Rung } from './ladder.js';

/** The fallback models from the environment's comma list: trimmed, without blanks, repeats or the primary model. */
export function parseFallbackModels(env: string | undefined, primary: string): string[] {
  const out: string[] = [];
  for (const raw of (env ?? '').split(',')) {
    const model = raw.trim();
    if (model !== '' && model !== primary && !out.includes(model)) out.push(model);
  }
  return out;
}

/**
 * One rung per model. `make` builds the call for a model at a sampling; `ready` (given for the fallback models, which
 * download in the background) says whether the model is in Ollama yet: a model that is not is skipped by the ladder,
 * never waited for, because the primary is the one a job holds for.
 */
export function buildRungs(
  models: readonly string[],
  base: Sampling,
  make: (model: string, sampling: Sampling) => GenerateText,
  ready?: (model: string) => boolean,
): Rung[] {
  return models.map((model, index) => ({
    model,
    generate: async (prompt, sampling) => {
      if (index > 0 && ready && !ready(model))
        throw new Error(`model unavailable: ${model} is not downloaded yet`);
      return make(model, sampling ?? base)(prompt);
    },
  }));
}
