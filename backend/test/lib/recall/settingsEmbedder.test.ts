import { DEFAULT_AI_SETTINGS, type AiSettings } from '@vtt-chat-app/shared';
import { describe, expect, it } from 'vitest';

import { createSettingsEmbedder } from '../../../src/lib/recall/settingsEmbedder.js';

describe('createSettingsEmbedder', () => {
  it('asks the local Ollama for whichever model the settings name at the time of the call', async () => {
    let settings: AiSettings = DEFAULT_AI_SETTINGS;
    const models: string[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      models.push(body.model);
      return new Response(
        JSON.stringify({ data: [{ index: 0, embedding: Array.from({ length: 768 }, () => 1) }] }),
      );
    }) as unknown as typeof fetch;
    const e = createSettingsEmbedder('http://ollama:11434', async () => settings, fetchImpl);
    await e.embedQuery('trader');
    settings = { ...settings, recall: { ...settings.recall, model: 'other-embed' } };
    await e.embedDocuments(['a']);
    expect(models).toEqual(['snowflake-arctic-embed:xs', 'other-embed']);
    expect(e.where).toBe('local');
  });
});
