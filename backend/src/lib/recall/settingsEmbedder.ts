import { createLocalEmbedder, type Embedder } from '@vtt-chat-app/ai';
import type { AiSettings } from '@vtt-chat-app/shared';

/**
 * The backend's embedder (0.8.0, Recall): always the server's own Ollama (searching must not depend on another machine
 * being awake), for whichever model the settings name when it is called, so `vtt-admin config set` needs no restart.
 */
export function createSettingsEmbedder(
  ollamaUrl: string,
  settings: () => Promise<AiSettings>,
  fetchImpl: typeof fetch = fetch,
): Embedder & { readonly model: string } {
  let model = 'snowflake-arctic-embed:xs';
  const current = async (): Promise<Embedder> => {
    model = (await settings()).recall.model;
    return createLocalEmbedder(ollamaUrl, model, fetchImpl);
  };
  return {
    get model() {
      return model;
    },
    where: 'local',
    embedDocuments: async (texts) => (await current()).embedDocuments(texts),
    embedQuery: async (text, opts) => (await current()).embedQuery(text, opts),
  };
}
