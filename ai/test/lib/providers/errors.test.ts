import { describe, expect, it } from 'vitest';

import {
  isContextOverflowMessage,
  isModelAbortMessage,
} from '../../../src/lib/providers/errors.js';

describe('isModelAbortMessage', () => {
  it("recognises Ollama's own wording for a model that aborted on its own output", () => {
    expect(isModelAbortMessage('prediction aborted, token repeat limit reached')).toBe(true);
    expect(isModelAbortMessage('model runner has unexpectedly stopped: repeat limit')).toBe(true);
  });
  it('is false for an ordinary failure, so a real outage keeps its own classification', () => {
    expect(isModelAbortMessage('fetch failed')).toBe(false);
    expect(isModelAbortMessage('busy')).toBe(false);
    expect(isModelAbortMessage('')).toBe(false);
  });
});

describe('isContextOverflowMessage', () => {
  it('recognises a prompt longer than the model can take, from Ollama and OpenAI-style servers', () => {
    expect(
      isContextOverflowMessage(
        'ollama request failed with status 400: {"error":"the prompt is longer than the context length currently available to the model"}',
      ),
    ).toBe(true);
    expect(isContextOverflowMessage("This model's maximum context length is 8192 tokens")).toBe(
      true,
    );
    expect(isContextOverflowMessage('context_length_exceeded')).toBe(true);
  });
  it('is false for other failures', () => {
    expect(isContextOverflowMessage('fetch failed')).toBe(false);
    expect(isContextOverflowMessage('prediction aborted, token repeat limit reached')).toBe(false);
  });
});
