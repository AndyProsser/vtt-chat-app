import { DEFAULT_AI_SETTINGS, type AiSettings } from '@vtt-chat-app/shared';
import { describe, expect, it, vi } from 'vitest';

import { createAiStatus } from '../../../src/lib/status/aiStatus.js';
import { loadView } from '../../../src/lib/status/load.js';
import { StatusService } from '../../../src/lib/status/statusService.js';

function settings(
  transcription: Partial<AiSettings['transcription']> = {},
  llm: Partial<AiSettings['llm']> = {},
): AiSettings {
  return {
    ...DEFAULT_AI_SETTINGS,
    transcription: { ...DEFAULT_AI_SETTINGS.transcription, ...transcription },
    llm: { ...DEFAULT_AI_SETTINGS.llm, ...llm },
  };
}
const remote = (url: string) => ({ kind: 'remote' as const, url });

describe('the AI services on the status page', () => {
  it('calls a remote on the operator’s network offloaded, and asks whether it answers', async () => {
    const reachable = vi.fn(async (url: string) => url.includes('gaming-pc'));
    const ai = createAiStatus({
      settings: async () => ({
        ...settings(remote('http://gaming-pc:8080'), remote('http://10.0.0.9:1')),
        fallback: { ...DEFAULT_AI_SETTINGS.fallback, enabled: false },
      }),
      localAi: async () => null,
      reachable,
    });
    expect(await ai()).toEqual({
      transcription: { modes: ['offload'], state: 'up' },
      summaries: { modes: ['offload'], state: 'down' },
    });
  });

  it('adds local when the work falls back to this server', async () => {
    const ai = createAiStatus({
      settings: async () => ({
        ...settings(remote('http://gaming-pc:8080'), remote('http://gaming-pc:8081')),
        fallback: { ...DEFAULT_AI_SETTINGS.fallback, enabled: true },
      }),
      localAi: async () => null,
      reachable: async () => true,
    });
    const view = await ai();
    expect(view?.transcription.modes).toEqual(['offload', 'local']);
    expect(view?.summaries.modes).toEqual(['offload', 'local']);
  });

  it('calls a remote outside the operator’s network cloud, and does not probe a cloud model', async () => {
    const reachable = vi.fn(async () => true);
    const ai = createAiStatus({
      settings: async () => settings(remote('https://asr.example.com'), { kind: 'claude' }),
      localAi: async () => null,
      reachable,
    });
    const view = await ai();
    expect(view?.transcription).toEqual({ modes: ['cloud'], cloud: 'other', state: 'up' });
    expect(view?.summaries).toEqual({ modes: ['cloud'], cloud: 'anthropic', state: 'unknown' });
    expect(reachable).toHaveBeenCalledTimes(1);
  });

  it('says which cloud for OpenAI', async () => {
    const ai = createAiStatus({
      settings: async () => settings({}, { kind: 'openai' }),
      localAi: async () => null,
      reachable: async () => true,
    });
    expect((await ai())?.summaries.cloud).toBe('openai');
  });

  it.each([
    [{ state: 'ready' as const }, { modes: ['local'], state: 'up' }],
    [
      { state: 'downloading' as const, percent: 43 },
      { modes: ['local'], state: 'downloading', percent: 43 },
    ],
    [
      { state: 'failed' as const, detail: 'secret path' },
      { modes: ['local'], state: 'down' },
    ],
    [null, { modes: ['local'], state: 'unknown' }],
  ])('a local model reported as %o shows as %o', async (model, expected) => {
    const ai = createAiStatus({
      settings: async () => settings(),
      localAi: async () => ({ at: 1000, llm: model, whisper: null }),
      reachable: async () => true,
      now: () => 2000,
    });
    expect((await ai())?.summaries).toEqual(expected);
  });

  it('probes at most once a minute, however often the public page is loaded', async () => {
    let now = 0;
    const reachable = vi.fn(async () => true);
    const ai = createAiStatus({
      settings: async () => settings(remote('http://gaming-pc:8080')),
      localAi: async () => null,
      reachable,
      now: () => now,
    });
    await ai();
    now = 59_000;
    await ai();
    expect(reachable).toHaveBeenCalledTimes(1);
    now = 61_000;
    await ai();
    expect(reachable).toHaveBeenCalledTimes(2);
  });

  it('is in the snapshot without any address, and a sleeping remote does not make the server unhealthy', async () => {
    const s = new StatusService({
      probes: [],
      onlinePlayers: () => 0,
      activeRecordings: () => 0,
      ai: createAiStatus({
        settings: async () => settings(remote('http://10.0.0.9:8080')),
        localAi: async () => null,
        reachable: async () => false,
      }),
      load: () => ({ cpu: 12, memory: 40 }),
    });
    const snap = await s.snapshot();
    expect(snap.ai?.transcription.state).toBe('down');
    expect(snap.load).toEqual({ cpu: 12, memory: 40 });
    expect(snap.ok).toBe(true);
    expect(JSON.stringify(snap)).not.toContain('10.0.0.9');
  });
});

describe('system load', () => {
  it('is the load per core and the memory in use, as whole percentages', () => {
    expect(loadView({ load1: 1, cores: 4, free: 3, total: 8 })).toEqual({ cpu: 25, memory: 63 });
  });
  it('never goes past 100', () => {
    expect(loadView({ load1: 9, cores: 4, free: 0, total: 8 })).toEqual({ cpu: 100, memory: 100 });
  });
});
