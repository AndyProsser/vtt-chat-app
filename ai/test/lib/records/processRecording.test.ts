import { DEFAULT_AI_SETTINGS, setAiSetting } from '@vtt-chat-app/shared';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Job, Recording, RecordingTrack, Segment } from '../../../src/types/index.js';
import { CANCELLED_MESSAGE, MemoryJobQueue } from '../../../src/lib/jobs/queue.js';
import type { Rung } from '../../../src/lib/quality/ladder.js';
import { buildJobProviders } from '../../../src/lib/providers/fromSettings.js';
import { processNext } from '../../../src/lib/jobs/worker.js';
import { MemoryPortraitStore } from '../../../src/lib/portrait/memoryStore.js';
import { MemoryRecordsStore } from '../../../src/lib/records/memoryRecordsStore.js';
import {
  createProcessRecordingHandler,
  PROCESS_RECORDING_JOB,
} from '../../../src/lib/records/processRecording.js';

const REC = 'rec-1';
const recording: Recording = {
  id: REC,
  campaignId: 'camp-1',
  startedAt: 0,
  stoppedAt: 10,
  status: 'stopped',
};
const track = (
  id: string,
  speaker: string,
  extra: Partial<RecordingTrack> = {},
): RecordingTrack => ({
  id,
  recordingId: REC,
  speakerId: speaker,
  speakerName: speaker.toUpperCase(),
  filePath: `/audio/${id}.ogg`,
  startOffsetMs: 0,
  private: false,
  transcribedAt: null,
  ...extra,
});

let records: MemoryRecordsStore;
let transcribed: string[];
let prompts: string[];
const say = (text: string, startMs = 0): Segment[] => [{ startMs, endMs: startMs + 1000, text }];

function handler(overrides: Partial<Parameters<typeof createProcessRecordingHandler>[0]> = {}) {
  return createProcessRecordingHandler({
    records,
    localTranscribe: () => async () => [],
    localGenerate: async (prompt) => {
      prompts.push(prompt);
      if (prompt.startsWith('You keep the campaign memory')) return 'NONE';
      // No title from the plain fake, so the other tests read the tale as the bard wrote it.
      if (prompt.startsWith('Name this session')) return '';
      // The scribe lays its notes out under headings (Stage 12 D); the other roles answer in plain text.
      return prompt.startsWith('You are the scribe')
        ? `## Events\n- summary #${prompts.length}`
        : `summary #${prompts.length}`;
    },
    transcribeAudioFile: async (file) => {
      transcribed.push(file);
      return say(`said in ${file}`);
    },
    now: () => 5000,
    ...overrides,
  });
}
const job = (): Job => ({
  id: 'j',
  kind: PROCESS_RECORDING_JOB,
  recordingId: REC,
  state: 'running',
  attempts: 1,
  maxAttempts: 5,
  runAfter: 0,
  lockedUntil: null,
  lastError: null,
  createdAt: 0,
  updatedAt: 0,
});

beforeEach(async () => {
  records = new MemoryRecordsStore();
  transcribed = [];
  prompts = [];
  records.campaigns.set('camp-1', 'Curse of Strahd');
  await records.putRecording({ ...recording });
  await records.putTrack(track('t-alice', 'alice'));
  await records.putTrack(track('t-bob', 'bob', { startOffsetMs: 2000 }));
});

describe('process-recording handler', () => {
  it('tells the DM when a session fails for good, but not when the operator cancelled it', async () => {
    await handler().onGiveUp?.(job(), 'whisper crashed');
    expect((await records.getRecording(REC))?.status).toBe('failed');
    expect(records.failedNotified).toEqual([REC]);
    await handler().onGiveUp?.(job(), CANCELLED_MESSAGE);
    expect(records.failedNotified).toEqual([REC]);
  });

  const titling = (answer: () => string) => async (prompt: string) => {
    prompts.push(prompt);
    if (prompt.startsWith('Name this session')) return answer();
    if (prompt.startsWith('You keep the campaign memory')) return 'NONE';
    return prompt.startsWith('You are the scribe') ? '## Events\n- a bell' : 'The bell rang.';
  };

  it('gives an untitled session tale a title of its own, and no other tale one (0.8.5)', async () => {
    await handler({ localGenerate: titling(() => 'The Sunken Bell') }).run(job());
    expect((await records.getSummary(REC, 'session', ''))?.text).toBe(
      '# The Sunken Bell\n\nThe bell rang.',
    );
    expect((await records.getSummary(REC, 'dm-only', ''))?.text).not.toContain('The Sunken Bell');
    expect(prompts.filter((p) => p.startsWith('Name this session'))).toHaveLength(1);
  });

  it('finishes the job with an untitled tale when the title cannot be had (0.8.5)', async () => {
    await handler({
      localGenerate: titling(() => {
        throw new Error('model gone');
      }),
    }).run(job());
    expect((await records.getSummary(REC, 'session', ''))?.text).toBe('The bell rang.');
    expect((await records.getRecording(REC))?.status).toBe('processed');
  });

  it('names the Game Master from the campaign, never a character the DM typed as (0.8.5)', async () => {
    records.dms.set('camp-1', { id: 'dm', name: 'Narrator' });
    await handler().run(job());
    expect(prompts.some((p) => p.includes('"Narrator" is the Game Master'))).toBe(true);
    // The old guess (whoever spoke first and was not a player) does not supply a name when the campaign does.
    expect(prompts.some((p) => p.includes('"ALICE" is the Game Master'))).toBe(false);
  });

  it('asks the gate before every model call and before each track is dispatched', async () => {
    let asked = 0;
    await handler({
      gate: async () => {
        asked++;
      },
    }).run(job());
    expect(prompts.length).toBeGreaterThan(0);
    // + the fixture's 2 tracks (alice, bob): since Task 5, the gate also covers track dispatch.
    expect(asked).toBe(prompts.length + 2);
  });

  it('runs up to trackConcurrency() tracks at once, not one at a time', async () => {
    await records.putTrack(track('t-carol', 'carol'));
    await records.putTrack(track('t-dave', 'dave'));
    let running = 0;
    let maxRunning = 0;
    await handler({
      trackConcurrency: async () => 2,
      transcribeAudioFile: async (file) => {
        running++;
        maxRunning = Math.max(maxRunning, running);
        await new Promise((r) => setTimeout(r, 10));
        running--;
        transcribed.push(file);
        return say('ok');
      },
    }).run(job());
    expect(maxRunning).toBe(2);
    expect(transcribed).toHaveLength(4);
  });

  it('keeps Whisper itself to one request at a time, however many tracks run concurrently', async () => {
    await records.putTrack(track('t-carol', 'carol'));
    await records.putTrack(track('t-dave', 'dave'));
    let inFlight = 0;
    let maxInFlight = 0;
    await handler({
      trackConcurrency: async () => 4,
      // Unlike every other fake in this file, this one actually calls the `transcribeWav` it's
      // given — so it exercises the shared Whisper mutex, not just the track-dispatch pool.
      transcribeAudioFile: async (file, transcribeWav) => transcribeWav(file),
      localTranscribe: () => async (wav) => {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 10));
        inFlight--;
        transcribed.push(wav);
        return say('ok');
      },
    }).run(job());
    expect(maxInFlight).toBe(1);
    expect(transcribed).toHaveLength(4);
  });

  it('saves the tracks that succeeded even when another track fails', async () => {
    await records.putTrack(track('t-carol', 'carol'));
    const saved: string[] = [];
    const failing = handler({
      trackConcurrency: async () => 3,
      transcribeAudioFile: async (file) => {
        if (file.includes('bob')) throw new Error('whisper exploded');
        return say('ok');
      },
    });
    const originalSave = records.saveTrackTranscript.bind(records);
    records.saveTrackTranscript = async (trackId, segments, at) => {
      saved.push(trackId);
      return originalSave(trackId, segments, at);
    };
    await expect(failing.run(job())).rejects.toThrow('whisper exploded');
    expect(saved.sort()).toEqual(['t-alice', 't-carol']);
  });

  it('behaves exactly as before with a single non-private track', async () => {
    // bob already has a transcript from an earlier attempt — only alice still needs work.
    await records.putTrack(track('t-bob', 'bob', { startOffsetMs: 2000, transcribedAt: 1 }));
    let seenRemaining: number | undefined;
    await handler({
      trackConcurrency: async (remaining) => {
        seenRemaining = remaining;
        return remaining;
      },
    }).run(job());
    expect(seenRemaining).toBe(1);
    expect(transcribed).toEqual(['/audio/t-alice.ogg']);
  });

  it("sizes trackConcurrency by tracks still needing work, not the recording's raw track count", async () => {
    await records.putTrack(track('t-carol', 'carol', { private: true }));
    await records.putTrack(track('t-dave', 'dave', { transcribedAt: 1 }));
    let seenRemaining: number | undefined;
    await handler({
      trackConcurrency: async (remaining) => {
        seenRemaining = remaining;
        return remaining;
      },
    }).run(job());
    // alice + bob still need work; carol is private and dave is already transcribed.
    expect(seenRemaining).toBe(2);
  });

  it('adds up what Claude was asked and records it on the job, even when the job then fails', async () => {
    const claudeCall = { model: 'claude-sonnet-5-5', inputTokens: 1000, outputTokens: 200 };
    const withUsage = (fail: boolean) =>
      handler({
        buildProviders: (settings, deps) => {
          deps.onUsage?.(claudeCall);
          deps.onUsage?.(claudeCall);
          if (fail) throw new Error('boom');
          return buildJobProviders(settings, deps);
        },
      });
    await expect(withUsage(true).run(job())).rejects.toThrow('boom');
    expect(records.jobUsage.get('j')).toEqual({
      model: 'claude-sonnet-5-5',
      inputTokens: 2000,
      outputTokens: 400,
      calls: 2,
    });
    await withUsage(false).run(job());
    expect(records.jobUsage.get('j')?.calls).toBe(4);
  });

  it('records which models did the job, so a tale can be traced to the model that wrote it', async () => {
    await handler({ localModelNames: { llm: 'qwen3:8b', story: 'gemma3:12b' } }).run(job());
    // (This fake answers the memory step with nothing it can read, which the repairs now say: see "says why" below.)
    expect(records.jobModels.get('j')).toMatchObject({
      transcription: 'Whisper (local)',
      scribe: 'qwen3:8b (local)',
      bard: 'gemma3:12b (local)',
    });
  });

  it('says so when a remote model could not be reached and the local one did the work', async () => {
    records.aiSettings = {
      ...records.aiSettings,
      llm: {
        ...records.aiSettings.llm,
        kind: 'remote',
        url: 'http://gpu:11434',
        model: 'qwen3:8b',
      },
    };
    await handler({
      localModelNames: { llm: 'qwen3:4b' },
      // The remote would be tried over the network: stand in for "it did not answer" with the local providers.
      buildProviders: (_settings, deps) => {
        deps.onFallback?.('llm', 'the remote server did not answer');
        return buildJobProviders(DEFAULT_AI_SETTINGS, deps);
      },
    }).run(job());
    expect(records.jobModels.get('j')).toMatchObject({
      scribe: 'qwen3:4b (local)',
      fellBack: ['llm'],
    });
  });

  it('records the models even when the job then fails', async () => {
    await expect(
      handler({
        localModelNames: { llm: 'qwen3:8b' },
        transcribeAudioFile: async () => {
          throw new Error('boom');
        },
      }).run(job()),
    ).rejects.toThrow('boom');
    expect(records.jobModels.get('j')?.scribe).toBe('qwen3:8b (local)');
  });

  it('transcribes every track, writes both summaries and marks the recording processed', async () => {
    await handler().run(job());
    expect(transcribed.sort()).toEqual(['/audio/t-alice.ogg', '/audio/t-bob.ogg']);
    expect((await records.getRecording(REC))?.status).toBe('processed');
    expect(await records.getSummary(REC, 'session', '')).toMatchObject({ visibility: 'members' });
    expect(await records.getSummary(REC, 'dm-only', '')).toMatchObject({ visibility: 'dm' });
  });

  it('writes a chapter summary for each part around a pause, and one per player character', async () => {
    records.players.set('camp-1', ['bob']); // alice is the DM
    for (const [at, event] of [
      [0, 'started'],
      [1000, 'paused'],
      [1500, 'resumed'],
      [9000, 'stopped'],
    ] as const) {
      await records.addRecordingEvent({ recordingId: REC, at, event });
    }
    await handler().run(job()); // alice speaks at 0 (part 1), bob at 2000 (part 2)
    const all = [...records.summaries.values()].map(
      (s) => `${s.kind}:${s.subject}:${s.visibility}`,
    );
    expect(all.sort()).toEqual(
      [
        'chapter:1:members',
        'chapter:2:members',
        'character:BOB:members',
        'dm-only::dm',
        'notes::dm',
        'session::members',
      ].sort(),
    );
    // The Game Master's copy of the notes: a heading per part, the scribe's headings under it, a bullet per event.
    expect((await records.getSummary(REC, 'notes', ''))?.text).toBe(
      '### Part 1\n\n#### Events\n- summary #1\n\n### Part 2\n\n#### Events\n- summary #2',
    );
    // The scribe reads each part once (two readings for five summaries); everything else is written from its notes.
    const readings = prompts.filter((p) => p.startsWith('You are the scribe'));
    expect(readings).toHaveLength(2);
    expect(readings[1]).toContain('said in /audio/t-bob.ogg');
    expect(readings[1]).not.toContain('said in /audio/t-alice.ogg');
    expect(prompts.filter((p) => p.includes('said in /audio/'))).toHaveLength(2);
    const chapter2 = prompts.find((p) => p.includes('part 2 of 2 of this session'));
    expect(chapter2).toMatch(/^You are the bard/);
    expect(chapter2).toContain('summary #2'); // the notes the scribe took of part 2
    expect(chapter2).not.toContain('summary #1');
    // The session's tale is told from both parts' notes, in order.
    const session = prompts.find((p) =>
      p.includes('Tell the tale of this session of the campaign'),
    );
    expect(session?.indexOf('summary #1')).toBeLessThan(session?.indexOf('summary #2') ?? 0);
    expect(prompts.find((p) => p.includes('as the story of "BOB"'))).toBeDefined();
    expect(prompts.find((p) => p.includes('for the Game Master only'))).toBeDefined();
    // The model is told whose lines are the Game Master's narration.
    expect(prompts[0]).toContain('"ALICE" is the Game Master');
  });

  it('a retry after the notes were stored does not take them again', async () => {
    records.players.set('camp-1', ['bob']);
    for (const [at, event] of [
      [0, 'started'],
      [1000, 'paused'],
      [1500, 'resumed'],
      [9000, 'stopped'],
    ] as const) {
      await records.addRecordingEvent({ recordingId: REC, at, event });
    }
    await handler().run(job());
    // The job died after the notes were stored (the tales were not written): a retry has only the stored notes.
    for (const [key, s] of records.summaries) if (s.kind !== 'notes') records.summaries.delete(key);
    prompts.length = 0;
    await handler().run(job());
    expect(prompts.filter((p) => p.startsWith('You are the scribe'))).toHaveLength(0);
    // ...and the tales are still told from those notes.
    const chapter2 = prompts.find((p) => p.includes('part 2 of 2 of this session'));
    expect(chapter2).toContain('summary #2');
    expect(await records.getSummary(REC, 'session', '')).toBeDefined();
  });

  it('paces chapter note-taking instead of firing every chapter at once, and logs each as it finishes', async () => {
    for (const [at, event] of [
      [0, 'started'],
      [5000, 'paused'],
      [5500, 'resumed'],
      [15000, 'paused'],
      [15500, 'resumed'],
      [25000, 'paused'],
      [25500, 'resumed'],
      [35000, 'paused'],
      [35500, 'resumed'],
      [45000, 'stopped'],
    ] as const) {
      await records.addRecordingEvent({ recordingId: REC, at, event });
    }
    let inFlight = 0;
    const observedConcurrency: number[] = [];
    const log: string[] = [];
    await handler({
      log: (l) => log.push(l),
      // alice speaks once in each of the 5 chapter windows; bob never speaks, so every utterance is alice's.
      transcribeAudioFile: async (file) => {
        if (!file.includes('t-alice')) return [];
        return [0, 10000, 20000, 30000, 40000].map((startMs) => ({
          startMs,
          endMs: startMs + 1000,
          text: `said at ${startMs}`,
        }));
      },
      localGenerate: async (prompt) => {
        prompts.push(prompt);
        if (!prompt.startsWith('You are the scribe')) return `summary #${prompts.length}`;
        inFlight += 1;
        observedConcurrency.push(inFlight);
        await new Promise((resolve) => setTimeout(resolve, 5));
        inFlight -= 1;
        return `## Events\n- summary #${prompts.length}`;
      },
    }).run(job());
    expect(Math.max(...observedConcurrency)).toBeLessThanOrEqual(2);
    const chapterNotesReady = log.filter((l) => /chapter \d+ notes ready/.test(l));
    expect(chapterNotesReady).toHaveLength(5);
  });

  it('still fails the job (and stores no notes) when one chapter in a batch fails, without starting the next batch', async () => {
    for (const [at, event] of [
      [0, 'started'],
      [5000, 'paused'],
      [5500, 'resumed'],
      [15000, 'paused'],
      [15500, 'resumed'],
      [25000, 'paused'],
      [25500, 'resumed'],
      [35000, 'paused'],
      [35500, 'resumed'],
      [45000, 'stopped'],
    ] as const) {
      await records.addRecordingEvent({ recordingId: REC, at, event });
    }
    let scribeCalls = 0;
    const flaky = handler({
      transcribeAudioFile: async (file) => {
        if (!file.includes('t-alice')) return [];
        return [0, 10000, 20000, 30000, 40000].map((startMs) => ({
          startMs,
          endMs: startMs + 1000,
          text: `said at ${startMs}`,
        }));
      },
      localGenerate: async (prompt) => {
        prompts.push(prompt);
        if (!prompt.startsWith('You are the scribe')) return `summary #${prompts.length}`;
        scribeCalls += 1;
        if (scribeCalls === 2) throw new Error('remote GPU unreachable'); // chapter 2, still in batch 1
        return `## Events\n- summary #${prompts.length}`;
      },
    });
    await expect(flaky.run(job())).rejects.toThrow('remote GPU unreachable');
    // Batch 1 (chapters 1 and 2) started; batch 2 (chapters 3 and 4) must never have been reached.
    expect(scribeCalls).toBe(2);
    expect(await records.getSummary(REC, 'notes', '')).toBeUndefined();
  });

  it('a retry after one chapter in a batch failed does not take that chapter again', async () => {
    for (const [at, event] of [
      [0, 'started'],
      [5000, 'paused'],
      [5500, 'resumed'],
      [15000, 'paused'],
      [15500, 'resumed'],
      [25000, 'paused'],
      [25500, 'resumed'],
      [35000, 'paused'],
      [35500, 'resumed'],
      [45000, 'stopped'],
    ] as const) {
      await records.addRecordingEvent({ recordingId: REC, at, event });
    }
    const transcribeAudioFile = async (file: string) => {
      if (!file.includes('t-alice')) return [];
      return [0, 10000, 20000, 30000, 40000].map((startMs) => ({
        startMs,
        endMs: startMs + 1000,
        text: `said at ${startMs}`,
      }));
    };
    let scribeCalls = 0;
    const flaky = handler({
      transcribeAudioFile,
      localGenerate: async (prompt) => {
        prompts.push(prompt);
        if (!prompt.startsWith('You are the scribe')) return `summary #${prompts.length}`;
        scribeCalls += 1;
        if (scribeCalls === 2) throw new Error('remote GPU unreachable'); // chapter 2, still in batch 1
        return `## Events\n- summary #${prompts.length}`;
      },
    });
    await expect(flaky.run(job())).rejects.toThrow('remote GPU unreachable');
    expect(scribeCalls).toBe(2); // chapter 1 ready, chapter 2 failed
    // A retry: chapter 1's notes are cached, so the scribe is asked for chapters 2, 3, 4 and 5 only.
    let retryScribeCalls = 0;
    const retried = handler({
      transcribeAudioFile,
      localGenerate: async (prompt) => {
        prompts.push(prompt);
        if (!prompt.startsWith('You are the scribe')) return `summary #${prompts.length}`;
        retryScribeCalls += 1;
        return `## Events\n- summary #${prompts.length}`;
      },
    });
    await retried.run(job());
    expect(retryScribeCalls).toBe(4);
  });

  it('weaves scene, effect, voice and group cues into what the model reads, and titles the scene chapter', async () => {
    await records.putTrack(
      track('t-long', 'carol', {
        // 70 s of speech after the scene starts, enough to open a chapter of its own
        startOffsetMs: 0,
      }),
    );
    const detail = (d: Record<string, unknown>) => d;
    await records.addRecordingEvent({ recordingId: REC, at: 0, event: 'started' });
    await records.addRecordingEvent({
      recordingId: REC,
      at: 120_000,
      event: 'scene',
      detail: detail({ action: 'start', name: 'Drowned Crypt', ambience: ['Eerie hum'] }),
    });
    await records.addRecordingEvent({
      recordingId: REC,
      at: 125_000,
      event: 'voice',
      detail: detail({ voice: 'dragon', by: 'ALICE' }),
    });
    await handler({
      transcribeAudioFile: async (file) =>
        file.includes('t-long')
          ? [{ startMs: 121_000, endMs: 191_000, text: 'we descend the stairs' }]
          : // a first chapter with a real stretch of talk (a thin opening is folded into the scene chapter, 0.8.3)
            say(`said in ${file} ${'and the talk went on '.repeat(25)}`),
    }).run(job());
    expect(prompts.find((p) => p.includes('part 2 of 2 of this session'))).toContain(
      'which began in the scene "Drowned Crypt"',
    );
    const [part1, chapter] = prompts.filter((p) => p.startsWith('You are the scribe'));
    expect(chapter).toContain('(cue) Scene started: "Drowned Crypt" (sounds: Eerie hum)');
    expect(chapter).toContain('(cue) ALICE switched to the character voice "dragon"');
    expect(chapter).toContain('not events');
    expect(part1).not.toContain('Drowned Crypt"');
    // Cues sit among the lines in time order.
    expect(chapter?.indexOf('Scene started')).toBeLessThan(chapter?.indexOf('we descend') ?? 0);
  });

  it('puts the speakers and their track offsets into what the model reads', async () => {
    await handler().run(job());
    expect(prompts[0]).toContain('ALICE');
    expect(prompts[0]).toContain('BOB');
    expect(prompts[0]).toContain('Curse of Strahd');
  });

  it('includes the chat typed during the recording, marked as typed, and never a whisper', async () => {
    await records.addRecordingEvent({
      recordingId: REC,
      at: 1500,
      event: 'chat',
      detail: { senderId: 'carol', senderName: 'CAROL', text: 'the key is under the mat' },
    });
    await records.addRecordingEvent({
      recordingId: REC,
      at: 1600,
      event: 'chat',
      detail: { senderId: 'dan', senderName: 'DAN', text: 'psst-whisper-xyz', to: 'alice' },
    });
    await handler().run(job());
    expect(prompts[0]).toContain('CAROL (typed): the key is under the mat');
    expect(prompts.join('\n')).not.toContain('psst-whisper-xyz');
  });

  it('summarises a session that was only typed, rather than calling it silent', async () => {
    const typedOnly = handler({ transcribeAudioFile: async () => [] });
    await records.addRecordingEvent({
      recordingId: REC,
      at: 100,
      event: 'chat',
      detail: { senderId: 'carol', senderName: 'CAROL', text: 'we met in the market' },
    });
    await typedOnly.run(job());
    expect(prompts.length).toBeGreaterThan(0);
    expect((await records.getSummary(REC, 'session', ''))?.text).not.toMatch(/No speech/);
  });

  it('NEVER transcribes or summarises a private track', async () => {
    await records.putTrack(track('t-whisper', 'carol', { private: true }));
    await handler().run(job());
    expect(transcribed).not.toContain('/audio/t-whisper.ogg');
    expect(prompts.join('\n')).not.toContain('CAROL');
    expect((await records.listTranscripts(REC)).map((t) => t.speaker.id)).not.toContain('carol');
    await expect(records.saveTrackTranscript('t-whisper', say('x'), 1)).rejects.toThrow(/private/);
  });

  it('resumes after a failure without redoing finished work', async () => {
    let calls = 0;
    const flaky = handler({
      transcribeAudioFile: async (file) => {
        transcribed.push(file);
        if (++calls === 2) throw new Error('whisper box fell over');
        return say('ok');
      },
    });
    await expect(flaky.run(job())).rejects.toThrow('fell over');
    expect(transcribed).toHaveLength(2);

    transcribed = [];
    await handler().run(job());
    expect(transcribed).toHaveLength(1); // only the track that had not finished
    expect((await records.getRecording(REC))?.status).toBe('processed');
  });

  it('resumes the notes pass at the piece it reached, not from the top (0.8.5)', async () => {
    // No pause and no scene: the whole transcript is one stretch, read in several pieces. Before 0.8.5 this case had
    // no checkpoint at all, so a job that died late read every piece again.
    const segments = Array.from({ length: 200 }, (_, i) => ({
      startMs: i * 40,
      endMs: i * 40 + 30,
      text: `line ${i} ${'p'.repeat(60)}`,
    }));
    const untilSecondPiece = handler({
      transcribeAudioFile: async () => segments,
      localGenerate: async (prompt) => {
        prompts.push(prompt);
        if (prompt.startsWith('You keep the campaign memory')) return 'NONE';
        if (prompt.startsWith('You are the scribe')) {
          if (prompt.includes('part 2 of')) throw new Error('the GPU fell over');
          return '## Events\n- A real reading.';
        }
        return 'summary';
      },
    });
    await expect(untilSecondPiece.run(job())).rejects.toThrow('fell over');

    prompts = [];
    await handler({ transcribeAudioFile: async () => segments }).run(job());
    const scribe = prompts.filter((p) => p.startsWith('You are the scribe'));
    expect(scribe.length).toBeGreaterThan(0);
    expect(scribe.some((p) => p.includes('part 1 of'))).toBe(false); // the saved piece
    expect(scribe.some((p) => p.includes('part 2 of'))).toBe(true);
    expect((await records.getRecording(REC))?.status).toBe('processed');
  });

  it('reads the transcript again on a reprocess, instead of reusing the saved notes (0.8.5)', async () => {
    const scribeAsks = () => prompts.filter((p) => p.startsWith('You are the scribe')).length;
    await handler().run(job());
    const first = scribeAsks();
    expect(first).toBeGreaterThan(0);

    // `recording reprocess` without --retranscribe: the operator asks for the work again, with today's model and prompts.
    await records.resetForReprocess(REC, { transcripts: false });
    prompts = [];
    await handler().run(job());
    expect(scribeAsks()).toBe(first);
  });

  it('tells the table when the summary is ready', async () => {
    await handler().run(job());
    expect(records.notified).toEqual([REC]);
  });

  it('does not rewrite a summary that already exists', async () => {
    await handler().run(job());
    const calls = prompts.length;
    await handler().run(job());
    expect(prompts).toHaveLength(calls);
  });

  it('records "no speech" without asking a model to invent a summary', async () => {
    const silent = handler({ transcribeAudioFile: async () => [] });
    await silent.run(job());
    expect(prompts).toHaveLength(0);
    expect((await records.getSummary(REC, 'session', ''))?.text).toMatch(/No speech/);
    expect((await records.getRecording(REC))?.status).toBe('processed');
  });

  it('uses the remote backend named in the settings and falls back to local when it is down', async () => {
    records.aiSettings = setAiSetting(
      setAiSetting(
        setAiSetting(DEFAULT_AI_SETTINGS, 'ai.llm.kind', 'remote'),
        'ai.llm.url',
        'http://gpu:11434',
      ),
      'ai.fallback.after-seconds',
      '0',
    );
    const log: string[] = [];
    const h = handler({
      log: (l) => log.push(l),
      // the real builder, with a fetch that always refuses, as a powered-off gaming PC would
      buildProviders: (settings, d) =>
        buildJobProviders(settings, {
          ...d,
          fetchImpl: (async () => {
            throw new TypeError('fetch failed');
          }) as unknown as typeof fetch,
        }),
    });
    await h.run(job());
    expect((await records.getSummary(REC, 'session', ''))?.text).toMatch(/^summary #/);
    expect(log.join('\n')).toContain('fell back to local');
  });

  it('fails instead of grinding on local CPU when the recording is too long for it', async () => {
    await records.putRecording({ ...recording, stoppedAt: 30 * 60_000 }); // a 30-minute recording
    records.aiSettings = setAiSetting(
      setAiSetting(
        setAiSetting(
          setAiSetting(DEFAULT_AI_SETTINGS, 'ai.llm.kind', 'remote'),
          'ai.llm.url',
          'http://gpu:11434',
        ),
        'ai.fallback.after-seconds',
        '0',
      ),
      'ai.fallback.max-local-minutes',
      '10', // the recording (30 min) is well over this
    );
    const log: string[] = [];
    const h = handler({
      log: (l) => log.push(l),
      buildProviders: (settings, d) =>
        buildJobProviders(settings, {
          ...d,
          fetchImpl: (async () => {
            throw new TypeError('fetch failed');
          }) as unknown as typeof fetch,
        }),
    });
    await expect(h.run(job())).rejects.toThrow(/too long|max-local-minutes/i);
    expect(log.join('\n')).not.toContain('fell back to local');
    expect(prompts).toHaveLength(0); // local was never actually asked to summarise
  });

  it('falls back to local for a many-hour recording when no cap is configured (never lost, by default)', async () => {
    await records.putRecording({ ...recording, stoppedAt: 5 * 60 * 60_000 }); // a 5-hour recording
    records.aiSettings = setAiSetting(
      setAiSetting(
        setAiSetting(DEFAULT_AI_SETTINGS, 'ai.llm.kind', 'remote'),
        'ai.llm.url',
        'http://gpu:11434',
      ),
      'ai.fallback.after-seconds',
      '0',
    );
    const h = handler({
      buildProviders: (settings, d) =>
        buildJobProviders(settings, {
          ...d,
          fetchImpl: (async () => {
            throw new TypeError('fetch failed');
          }) as unknown as typeof fetch,
        }),
    });
    await h.run(job());
    expect((await records.getSummary(REC, 'session', ''))?.text).toMatch(/^summary #/);
  });

  it('with an explicit cap set, treats an unknown duration (stoppedAt still null) as too long, not as 0', async () => {
    await records.putRecording({ ...recording, stoppedAt: null });
    records.aiSettings = setAiSetting(
      setAiSetting(
        setAiSetting(
          setAiSetting(DEFAULT_AI_SETTINGS, 'ai.llm.kind', 'remote'),
          'ai.llm.url',
          'http://gpu:11434',
        ),
        'ai.fallback.after-seconds',
        '0',
      ),
      'ai.fallback.max-local-minutes',
      '10',
    );
    const h = handler({
      buildProviders: (settings, d) =>
        buildJobProviders(settings, {
          ...d,
          fetchImpl: (async () => {
            throw new TypeError('fetch failed');
          }) as unknown as typeof fetch,
        }),
    });
    await expect(h.run(job())).rejects.toThrow(/too long|max-local-minutes/i);
    expect(prompts).toHaveLength(0);
  });

  it('fails clearly for a recording that does not exist', async () => {
    await expect(handler().run({ ...job(), recordingId: 'nope' })).rejects.toThrow(
      /does not exist/,
    );
  });

  it('marks the recording failed when the job gives up', async () => {
    await handler().onGiveUp?.(job(), 'x');
    expect((await records.getRecording(REC))?.status).toBe('failed');
  });
});

describe('through the queue', () => {
  it('a job that fails then succeeds ends processed, with the worker doing the retrying', async () => {
    const queue = new MemoryJobQueue();
    await queue.enqueue({ kind: PROCESS_RECORDING_JOB, recordingId: REC }, 0);
    let fail = true;
    const handlers = {
      [PROCESS_RECORDING_JOB]: handler({
        transcribeAudioFile: async (f) => {
          if (fail) throw new Error('transient');
          return say(f);
        },
      }),
    };
    let t = 1000;
    await processNext({ queue, handlers, now: () => t });
    expect((await queue.list())[0]).toMatchObject({ state: 'queued', attempts: 1 });
    fail = false;
    t += 60_000;
    await processNext({ queue, handlers, now: () => t });
    expect((await queue.list())[0]?.state).toBe('done');
    expect((await records.getRecording(REC))?.status).toBe('processed');
  });
});

describe('the campaign vocabulary (Stage 12 B and C)', () => {
  const names = [{ term: 'Ravenshade', aliases: ['raven shade'], rank: 0 }];
  const heard = async (): Promise<Segment[]> => say('We met raven shade at dawn.');

  async function run(glossary: string) {
    records.vocabulary.set('camp-1', names);
    records.aiSettings = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.transcription.glossary', glossary);
    let prompt: string | undefined = 'untouched';
    await handler({
      transcribeAudioFile: heard,
      buildProviders: (settings, deps) => {
        prompt = deps.transcriptionPrompt;
        return buildJobProviders(settings, deps);
      },
    }).run(job());
    const [first] = await records.listTranscripts(REC);
    return { prompt, text: first?.segments[0]?.text };
  }

  it('corrects by default and sends no prompt', async () => {
    expect(await run('corrections')).toEqual({
      prompt: undefined,
      text: 'We met Ravenshade at dawn.',
    });
  });

  it('with prompt only, sends the names and leaves the text as heard', async () => {
    expect(await run('prompt')).toEqual({
      prompt: 'Names in this game: Ravenshade.',
      text: 'We met raven shade at dawn.',
    });
  });

  it('with both, does both', async () => {
    expect(await run('both')).toEqual({
      prompt: 'Names in this game: Ravenshade.',
      text: 'We met Ravenshade at dawn.',
    });
  });

  it('with off, does neither', async () => {
    expect(await run('off')).toEqual({ prompt: undefined, text: 'We met raven shade at dawn.' });
  });
});

describe('the storyteller and the Game Master’s notes (Stage 12 E and G)', () => {
  const secret = 'The cult serves Vecna.';
  async function run(bard: 'tavern' | 'drunken' | 'sarcastic', off: string[] = []) {
    records.bards.set('camp-1', bard);
    records.notesOf.set('camp-1', secret);
    let settings = DEFAULT_AI_SETTINGS;
    for (const id of off) settings = setAiSetting(settings, `ai.storyteller.${id}` as never, 'off');
    records.aiSettings = settings;
    await handler().run(job());
    const by = (needle: string) => prompts.filter((p) => p.includes(needle));
    return {
      scribe: by('You are the scribe').join('\n'),
      tale: by('You are the bard').join('\n'),
      brief: by('You are the Chronicler').join('\n'),
    };
  }

  it('tells the tale in the campaign’s voice', async () => {
    const out = await run('sarcastic');
    expect(out.tale).toContain('the Wry Jester');
    expect(out.tale).not.toContain('the Tavern Bard');
  });

  it('never gives the drunken tale a link taken from the notes (0.9.6)', async () => {
    const entry = (id: string, name: string) => ({
      id,
      kind: 'npc' as const,
      name,
      aliases: [],
      gist: 'Of the harbour.',
      firstRecordingId: 'earlier',
      firstSeen: 1,
      lastSeen: 1,
      timesSeen: 2,
    });
    // Always named to the tale by the gist below, so the link between them is offered too.
    records.memory.set('camp-1', [entry('m-gary', 'Gary'), entry('m-mabel', 'Mabel Thrupp')]);
    records.relations.set(
      'camp-1',
      new Map([
        [
          'm-gary|m-mabel',
          { from: 'Gary', to: 'Mabel Thrupp', fact: 'is secretly her brother', fromNotes: true },
        ],
      ]),
    );
    const out = await run('drunken');
    expect(out.tale).toContain('Mabel Thrupp');
    expect(out.tale).not.toContain('secretly her brother');
    expect(out.brief).toContain('secretly her brother');
  });

  it('falls back to the Tavern Bard when the operator has turned the storyteller off', async () => {
    const out = await run('sarcastic', ['sarcastic']);
    expect(out.tale).toContain('the Tavern Bard');
    expect(out.tale).not.toContain('the Wry Jester');
  });

  it('gives the Game Master’s notes to the Chronicler only, for every storyteller but the drunkard', async () => {
    const out = await run('tavern');
    expect(out.brief).toContain('Vecna');
    expect(out.tale).not.toContain('Vecna');
    expect(out.scribe).not.toContain('Vecna');
  });

  it('lets the Tipsy Minstrel read them, and still never the scribe', async () => {
    const out = await run('drunken');
    expect(out.tale).toContain('the Tipsy Minstrel');
    expect(out.tale).toContain('Vecna');
    expect(out.brief).toContain('Vecna');
    expect(out.scribe).not.toContain('Vecna');
  });

  it('passes the operator’s limits to the tale', async () => {
    records.aiSettings = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.tale.content', 'clean');
    await handler().run(job());
    expect(prompts.filter((p) => p.includes('You are the bard')).join('\n')).toMatch(
      /language clean/,
    );
  });
});

describe("the operator's context window (chunking)", () => {
  // A tiny configured window makes even these short canned notes look oversized, so the condense
  // prompt ("Rewrite them as noticeably shorter notes") must appear; a larger (or default) window
  // must not trigger it on the same notes. `ai.llm.context` only takes effect for `remote` — `local`'s
  // worker pins a fixed `num_ctx` the setting can't reach (ai/src/lib/tokenBudget.ts), so these use
  // `kind: remote` with a never-reachable URL (the same "powered-off gaming PC" shape as the backend
  // test above) so every call falls back to the handler's own local mock instead of hitting the network.
  const condensed = () => prompts.some((p) => p.includes('Rewrite them as a short recap'));
  const remoteWith = (context: string) =>
    setAiSetting(
      setAiSetting(
        setAiSetting(
          setAiSetting(DEFAULT_AI_SETTINGS, 'ai.llm.kind', 'remote'),
          'ai.llm.url',
          'http://gpu:11434',
        ),
        'ai.llm.context',
        context,
      ),
      'ai.fallback.after-seconds', // fall back to the local mock at once; no real 10-minute wait in a test
      '0',
    );
  const unreachableRemote = (overrides: Partial<Parameters<typeof handler>[0]> = {}) =>
    handler({
      ...overrides,
      buildProviders: (settings, d) => {
        overrides.buildProviders?.(settings, d); // let a caller also observe the call (e.g. onUsage)
        return buildJobProviders(settings, {
          ...d,
          fetchImpl: (async () => {
            throw new TypeError('fetch failed');
          }) as unknown as typeof fetch,
        });
      },
    });

  it('condenses the notes when the configured context window is small', async () => {
    records.aiSettings = remoteWith('5');
    await unreachableRemote().run(job());
    expect(condensed()).toBe(true);
  });

  it('does not condense when the configured context window is large', async () => {
    records.aiSettings = remoteWith('8192');
    await unreachableRemote().run(job());
    expect(condensed()).toBe(false);
  });

  it('honours a configured context for local too, now that the worker sends it as num_ctx', async () => {
    records.aiSettings = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.llm.context', '5'); // kind stays the default, local
    await handler().run(job());
    expect(condensed()).toBe(true);
  });

  it('shortens notes that overflow the window through the repair ladder (0.8.5)', async () => {
    records.aiSettings = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.llm.context', '5');
    const asked: { model: string; prompt: string }[] = [];
    const rungFor = (model: string, recap: string) => ({
      model,
      generate: async (prompt: string) => {
        asked.push({ model, prompt });
        if (prompt.includes('Rewrite them as a short recap')) return recap;
        return prompt.startsWith('You are the scribe')
          ? '## Events\n- the party met a trader'
          : 'NONE';
      },
    });
    await handler({
      rungs: {
        scribe: [rungFor('primary', ''), rungFor('fallback', 'A short recap.')],
        story: [rungFor('primary', 'a tale'), rungFor('fallback', 'a tale')],
      },
    }).run(job());
    // The primary model refused the shortening (an empty answer is a ladder failure, not a job failure).
    expect(asked.some((a) => a.model === 'fallback' && a.prompt.includes('short recap'))).toBe(
      true,
    );
    expect((await records.getRecording(REC))?.status).toBe('processed');
  });

  it('logs once when a prompt runs close to the configured window', async () => {
    records.aiSettings = remoteWith('100');
    const log: string[] = [];
    const call = { model: 'm', inputTokens: 95, outputTokens: 1 };
    const h = unreachableRemote({
      log: (l) => log.push(l),
      buildProviders: (_settings, d) => d.onUsage?.(call),
    });
    await h.run(job());
    const matches = log.filter((l) => l.includes('used') && l.includes('window'));
    expect(matches).toHaveLength(1);
  });

  it('clamps to the local fallback window when fallback is enabled, even for a bigger configured one', async () => {
    records.aiSettings = setAiSetting(remoteWith('40960'), 'ai.fallback.enabled', 'true');
    const log: string[] = [];
    // 10,000 inputTokens is under 70% of 40,960 (28,672) but over 70% of the 8,192 local fallback cap (5,734).
    const call = { model: 'm', inputTokens: 10_000, outputTokens: 1 };
    const h = unreachableRemote({
      log: (l) => log.push(l),
      buildProviders: (_settings, d) => d.onUsage?.(call),
    });
    await h.run(job());
    expect(log.some((l) => l.includes('used') && l.includes('8192-token window'))).toBe(true);
  });

  it('does not log when a prompt is well under the configured window', async () => {
    records.aiSettings = remoteWith('100');
    const log: string[] = [];
    const call = { model: 'm', inputTokens: 50, outputTokens: 1 };
    const h = unreachableRemote({
      log: (l) => log.push(l),
      buildProviders: (_settings, d) => d.onUsage?.(call),
    });
    await h.run(job());
    expect(log.some((l) => l.includes('used') && l.includes('window'))).toBe(false);
  });

  it('never logs or throws when nothing reports usage at all', async () => {
    const log: string[] = [];
    await handler({ log: (l) => log.push(l) }).run(job());
    expect(log.some((l) => l.includes('used') && l.includes('window'))).toBe(false);
  });
});

describe('campaign memory (Stage 12 F)', () => {
  const gary = {
    id: 'm-gary',
    kind: 'npc' as const,
    name: 'Gary the Grumpy Gnome',
    aliases: ['Gary'],
    gist: 'Sells lanterns in Dunmere and owes the party a favour.',
    firstRecordingId: 'rec-0',
    firstSeen: 1,
    lastSeen: 1,
    timesSeen: 1,
  };

  /** A scribe that says the party met Gary, and a memory step that answers `memoryAnswer`. */
  function handlerWith(memoryAnswer: string) {
    return handler({
      localGenerate: async (prompt) => {
        prompts.push(prompt);
        if (prompt.startsWith('You keep the campaign memory')) return memoryAnswer;
        return prompt.startsWith('You are the scribe')
          ? '## Events\n- The party found Gary again and bought a lantern.'
          : 'told';
      },
    });
  }

  it('saves the relations and threads the memory step names, by the entries’ real names', async () => {
    records.memory.set('camp-1', [gary]);
    await handlerWith(
      [
        'npc | Mabel Thrupp | none | Ferries the party.',
        'thread | Who lit the lantern? | none | Open.',
        'relation | Gary | Mabel Thrupp | sold her a lantern',
        'relation | Gary | Nobody Known | dropped',
      ].join('\n'),
    ).run(job());
    const kept = [...(records.relations.get('camp-1')?.values() ?? [])];
    expect(kept).toEqual([
      { from: 'Gary the Grumpy Gnome', to: 'Mabel Thrupp', fact: 'sold her a lantern' },
    ]);
    expect((await records.listMemory('camp-1')).map((e) => [e.kind, e.name])).toEqual(
      expect.arrayContaining([['thread', 'Who lit the lantern?']]),
    );
  });

  it('catches a duplicate made in an earlier session, and suggests folding it in (0.8.3)', async () => {
    const alaric = {
      ...gary,
      id: 'm-alaric',
      name: 'Ser Alaric Penhallow',
      aliases: [],
      timesSeen: 3,
    };
    const misheard = {
      ...gary,
      id: 'm-pen',
      name: 'Ser Alaric Pen Hollow',
      aliases: [],
      timesSeen: 1,
    };
    records.memory.set('camp-1', [alaric, misheard]);
    await handlerWith('npc | Mabel Thrupp | none | Ferries the party.').run(job());
    expect(records.suggestions.map((x) => [x.entryId, x.name])).toEqual([
      ['m-alaric', 'Ser Alaric Pen Hollow'],
    ]);
  });

  describe('connections across sessions (0.8.3)', () => {
    const garn = {
      ...gary,
      id: 'm-garn',
      name: 'Garn Ashdown',
      aliases: ['Old Gravel'],
      gist: 'Treasurer of the Brass Hand; keeps its ledgers.',
      timesSeen: 3,
    };
    const treasurerLine =
      'npc | the treasurer | none | Brass Hand treasurer who paid the dockhands in silver.';
    const connecting = (answer: string | Error, seen: string[] = []) =>
      handler({
        localGenerate: async (prompt) => {
          prompts.push(prompt);
          if (prompt.startsWith('You look for connections')) {
            seen.push(prompt);
            if (answer instanceof Error) throw answer;
            return answer;
          }
          if (prompt.startsWith('You keep the campaign memory')) return treasurerLine;
          return prompt.startsWith('You are the scribe')
            ? '## Events\n- The treasurer of the Brass Hand paid the dockhands.'
            : 'told';
        },
      });

    it('suggests that a new entry is an old one under another name', async () => {
      records.memory.set('camp-1', [garn]);
      await connecting('1 | same').run(job());
      expect(records.suggestions.map((x) => [x.entryId, x.name])).toEqual([
        ['m-garn', 'the treasurer'],
      ]);
    });

    it('still asks about a pair the DM’s notes linked, so a session can teach it', async () => {
      records.memory.set('camp-1', [garn, { ...garn, id: 'm-t', name: 'the treasurer' }]);
      records.relations.set(
        'camp-1',
        new Map([
          ['m-t|m-garn', { from: 'the treasurer', to: 'Garn Ashdown', fact: 'x', fromNotes: true }],
        ]),
      );
      const seen: string[] = [];
      await connecting('1 | same', seen).run(job());
      expect(seen.join('\n')).toContain('Garn Ashdown');
    });

    it('keeps a link between this session and an older entry', async () => {
      records.memory.set('camp-1', [garn]);
      await connecting('1 | related | the treasurer works under Garn Ashdown').run(job());
      const kept = [...(records.relations.get('camp-1')?.values() ?? [])];
      expect(kept).toEqual([
        {
          from: 'the treasurer',
          to: 'Garn Ashdown',
          fact: 'the treasurer works under Garn Ashdown',
        },
      ]);
    });

    it('never shows the connections step an entry only the DM may see', async () => {
      records.memory.set('camp-1', [{ ...garn, visibility: 'dm' as const }]);
      const seen: string[] = [];
      await connecting('1 | same', seen).run(job());
      expect(seen.join('\n')).not.toContain('Garn Ashdown');
    });

    it('never costs the memory when it fails', async () => {
      records.memory.set('camp-1', [garn]);
      await connecting(new Error('model fell over')).run(job());
      expect((await records.listMemory('camp-1')).map((e) => e.name)).toContain('the treasurer');
      expect(records.jobModels.get('j')?.repairs?.counts['connections-failed']).toBe(1);
    });
  });

  describe('links to earlier sessions in the DM brief (0.8.4)', () => {
    it('adds a "From earlier sessions" section after the Chronicler’s own words, with no extra model call', async () => {
      records.memory.set('camp-1', [gary]);
      records.recordings.set('rec-0', {
        id: 'rec-0',
        campaignId: 'camp-1',
        startedAt: Date.UTC(2026, 10, 21, 19),
        stoppedAt: Date.UTC(2026, 10, 21, 22),
        status: 'processed',
      });
      await handlerWith('npc | Mabel Thrupp | none | Ferries the party.').run(job());
      const calls = prompts.length;
      const brief = (await records.getSummary(REC, 'dm-only', ''))!.text;
      expect(brief.startsWith('told')).toBe(true);
      expect(brief).toContain('## From earlier sessions');
      expect(brief).toContain(
        '- **Gary the Grumpy Gnome** (person, first met 21 Nov): Sells lanterns in Dunmere and owes the party a favour.',
      );
      expect(prompts).toHaveLength(calls);
    });

    it('leaves the brief as the Chronicler wrote it when memory is off or nothing comes back', async () => {
      await handlerWith('npc | Mabel Thrupp | none | Ferries the party.').run(job());
      expect((await records.getSummary(REC, 'dm-only', ''))!.text).toBe('told');
    });
  });

  it('holds a near-miss name for the DM instead of making a second entry', async () => {
    records.memory.set('camp-1', [gary]);
    await handlerWith('npc | Gary the Grumpy Gnom | none | Sold a lantern again.').run(job());
    expect(await records.listMemory('camp-1')).toHaveLength(1);
    expect(records.suggestions.map((x) => [x.entryId, x.name])).toEqual([
      ['m-gary', 'Gary the Grumpy Gnom'],
    ]);
  });

  it('offers the memory step the passages the DM opened in Recall, and counts the entries opened as recalled', async () => {
    records.memory.set('camp-1', [gary]);
    records.recallMarks.push(
      {
        id: 'k1',
        campaignId: 'camp-1',
        passage: {
          id: 'p1',
          label: 'Session 1 · Spoken',
          text: 'A trader called Vasco sold us rope.',
        },
      },
      { id: 'k2', campaignId: 'camp-1', entryId: 'm-gary' },
      { id: 'k3', campaignId: 'camp-1', entryId: 'm-gary' },
      { id: 'k4', campaignId: 'other', entryId: 'm-gary' },
    );
    await handlerWith('NONE').run(job());
    expect(prompts.find((p) => p.startsWith('You keep the campaign memory'))).toContain(
      'A trader called Vasco sold us rope.',
    );
    expect(records.timesRecalled.get('m-gary')).toBe(2);
    expect(records.recallMarks.map((m) => [m.id, m.promotedAt !== undefined])).toEqual([
      ['k1', true],
      ['k2', true],
      ['k3', true],
      ['k4', false],
    ]);
  });

  it('leaves the marks for the next session when the memory step fails', async () => {
    records.recallMarks.push({ id: 'k1', campaignId: 'camp-1', entryId: 'm-gary' });
    await handlerWith('I cannot do that.').run(job());
    expect(records.recallMarks[0]!.promotedAt).toBeUndefined();
    expect(records.timesRecalled.size).toBe(0);
  });

  it('shows the tale a relation between two table entries, and the brief one that touches a secret', async () => {
    const mabel = { ...gary, id: 'm-mabel', name: 'Mabel Thrupp', aliases: [], gist: 'Ferries.' };
    const secret = {
      ...gary,
      id: 'm-secret',
      name: 'Mother Tidewarden',
      aliases: [],
      gist: 'Rang the bell herself.',
      visibility: 'dm' as const,
    };
    records.memory.set('camp-1', [gary, mabel, secret]);
    records.relations.set(
      'camp-1',
      new Map([
        [
          'm-gary|m-mabel',
          { from: 'Gary the Grumpy Gnome', to: 'Mabel Thrupp', fact: 'owes her a ferry fare' },
        ],
        [
          'm-gary|m-secret',
          { from: 'Gary the Grumpy Gnome', to: 'Mother Tidewarden', fact: 'is her cousin' },
        ],
      ]),
    );
    await handlerWith('NONE').run(job());
    const tale = prompts.find((p) => p.includes('You are the bard'))!;
    expect(tale).toContain('Gary the Grumpy Gnome → Mabel Thrupp: owes her a ferry fare');
    expect(tale).not.toContain('Tidewarden');
    expect(tale).not.toContain('cousin');
    const brief = prompts.find((p) => p.includes('You are the Chronicler'))!;
    expect(brief).toContain('is her cousin');
  });

  it('keeps a link from the DM’s notes out of the tale, between entries the table knows too', async () => {
    const mabel = { ...gary, id: 'm-mabel', name: 'Mabel Thrupp', aliases: [], gist: 'Ferries.' };
    records.memory.set('camp-1', [gary, mabel]);
    records.relations.set(
      'camp-1',
      new Map([
        [
          'm-gary|m-mabel',
          {
            from: 'Gary the Grumpy Gnome',
            to: 'Mabel Thrupp',
            fact: 'is secretly her brother',
            fromNotes: true,
          },
        ],
      ]),
    );
    await handlerWith('NONE').run(job());
    expect(prompts.find((p) => p.includes('You are the bard'))).not.toContain('secretly');
    expect(prompts.find((p) => p.includes('You are the Chronicler'))).toContain(
      'is secretly her brother',
    );
  });

  it('hands the tale and the brief what earlier sessions learned, and never the scribe', async () => {
    records.memory.set('camp-1', [gary]);
    await handlerWith('NONE').run(job());
    const tale = prompts.find((p) => p.includes('You are the bard'));
    expect(tale).toContain('Gary the Grumpy Gnome (person; also Gary): Sells lanterns');
    expect(prompts.find((p) => p.includes('You are the Chronicler'))).toContain('Gary the Grumpy');
    expect(prompts.find((p) => p.startsWith('You are the scribe'))).not.toContain(
      'Gary the Grumpy',
    );
  });

  it('never hands the bard a DM-only entry, but gives it to the DM’s brief (security review, 2026-12-05)', async () => {
    const secret = {
      ...gary,
      id: 'm-secret',
      name: 'Mother Tidewarden',
      aliases: [],
      gist: 'Secretly rang the Skelling Bell herself.',
      visibility: 'dm' as const,
      dmOwned: true,
    };
    records.memory.set('camp-1', [gary, secret]);
    // The scribe names her, so memory would pick her for any prompt that may see her.
    await handler({
      localGenerate: async (prompt) => {
        prompts.push(prompt);
        if (prompt.startsWith('You keep the campaign memory')) return 'NONE';
        return prompt.startsWith('You are the scribe')
          ? '## Events\n- Mother Tidewarden and Gary met the party at the bell.'
          : 'told';
      },
    }).run(job());
    expect(prompts.find((p) => p.includes('You are the bard'))).toContain('Gary the Grumpy');
    expect(prompts.find((p) => p.includes('You are the bard'))).not.toContain('Secretly rang');
    expect(prompts.find((p) => p.includes('You are the Chronicler'))).toContain('Secretly rang');
  });

  it('never shows the memory step a DM-only gist, so it cannot copy it into a table entry (final review)', async () => {
    const secret = {
      ...gary,
      id: 'm-quest',
      kind: 'quest' as const,
      name: 'The Patron',
      aliases: [],
      gist: 'the patron is secretly the lich',
      visibility: 'dm' as const,
      dmOwned: true,
    };
    records.memory.set('camp-1', [gary, secret]);
    await handlerWith('NONE').run(job());
    const memoryPrompt = prompts.find((p) => p.startsWith('You keep the campaign memory'));
    expect(memoryPrompt).toBeDefined();
    expect(memoryPrompt).not.toContain('secretly the lich');
    // Not even its name: a DM-only name or alias can be the secret itself (security review).
    expect(memoryPrompt).not.toContain('The Patron');
  });

  it('does not show a session the entries it taught itself', async () => {
    records.memory.set('camp-1', [{ ...gary, firstRecordingId: REC }]);
    await handlerWith('NONE').run(job());
    expect(prompts.find((p) => p.includes('You are the bard'))).not.toContain(
      'From earlier sessions',
    );
  });

  it('learns from the session: a new entry, and Gary met again', async () => {
    records.memory.set('camp-1', [gary]);
    await handlerWith(
      'npc | Gary the Grumpy Gnome | Gary | Sold the party a lantern; still owes a favour.\nlocation | Dunmere | none | A market town where Gary has his stall.',
    ).run(job());
    const kept = await records.listMemory('camp-1');
    const g = kept.find((e) => e.id === 'm-gary');
    expect(g?.timesSeen).toBe(2);
    expect(g?.gist).toMatch(/lantern/);
    expect(kept.find((e) => e.name === 'Dunmere')?.firstRecordingId).toBe(REC);
    expect(await records.memoryApplied(REC)).toBe(true);
  });

  it('counts a session once, however often the job runs', async () => {
    await handlerWith('npc | Pim | none | A halfling with a lantern.').run(job());
    await handlerWith('npc | Pim | none | A halfling with a lantern.').run(job());
    expect((await records.listMemory('camp-1'))[0]?.timesSeen).toBe(1);
  });

  it('never fails the job when the memory step cannot be done', async () => {
    await handlerWith('I could not do that.').run(job());
    expect((await records.getRecording(REC))?.status).toBe('processed');
    expect(await records.memoryApplied(REC)).toBe(false); // so a later run tries again
  });

  it('does nothing when the operator has turned it off', async () => {
    records.memory.set('camp-1', [gary]);
    records.aiSettings = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.memory.enabled', 'false');
    await handlerWith('npc | Pim | none | Someone.').run(job());
    expect(prompts.some((p) => p.startsWith('You keep the campaign memory'))).toBe(false);
    expect(prompts.find((p) => p.includes('You are the bard'))).not.toContain(
      'From earlier sessions',
    );
  });
  describe('the repair ladder (0.8.3)', () => {
    const talk = `${'Hesper Doyle hired the party at the Weavers Hall. '.repeat(14)}`;
    const answer = (prompt: string): string =>
      prompt.startsWith('You keep the campaign memory') ||
      prompt.startsWith('You are checking a story')
        ? 'NONE'
        : prompt.startsWith('You are the scribe')
          ? '## Events\n- Hesper Doyle hired the party at the Weavers Hall.'
          : 'Hesper Doyle hired the party at the Weavers Hall.';
    const dockTalk = `${'Fennick Roe is a dockhand who saw the fire and will talk for coin, said Hesper Doyle of the Weavers Hall. '.repeat(8)}`;
    const aborting = (calls: string[]): Rung => ({
      model: 'qwen',
      generate: async (prompt) => {
        calls.push(prompt);
        throw new Error('ollama: prediction aborted, token repeat limit reached');
      },
    });
    const working = (calls: string[]): Rung => ({
      model: 'llama',
      generate: async (prompt) => {
        calls.push(prompt);
        return answer(prompt);
      },
    });

    it('finishes the job on the next model when the first aborts, and records what was repaired', async () => {
      const first: string[] = [];
      const second: string[] = [];
      await handler({
        transcribeAudioFile: async () => say(talk),
        rungs: {
          scribe: [aborting(first), working(second)],
          story: [aborting(first), working(second)],
        },
      }).run(job());
      expect(second.length).toBeGreaterThan(0);
      const models = records.jobModels.get('j');
      expect(models?.repairs?.counts.abort).toBeGreaterThan(0);
      expect(models?.repairs?.counts.rung).toBeGreaterThan(0);
      expect(models?.repairs?.models).toContain('llama');
    });

    it('starts a retry of the job one model later', async () => {
      const first: string[] = [];
      const second: string[] = [];
      await handler({
        transcribeAudioFile: async () => say(talk),
        rungs: {
          scribe: [aborting(first), working(second)],
          story: [aborting(first), working(second)],
        },
      }).run({ ...job(), attempts: 2 });
      expect(first).toHaveLength(0);
      expect(second.length).toBeGreaterThan(0);
    });

    it('gives a person the notes name an entry when the memory answer left them out', async () => {
      const notesAnswer =
        '## Non-player characters\n- Fennick Roe: a dockhand who saw the fire and will talk for coin.\n- Hesper Doyle: the guildmaster of the Weavers Hall.';
      const calls: string[] = [];
      const model: Rung = {
        model: 'qwen',
        generate: async (prompt) => {
          calls.push(prompt);
          if (prompt.startsWith('You keep the campaign memory')) {
            return prompt.includes('are not in the memory yet')
              ? 'npc | Fennick Roe | none | Dockhand who saw the fire.'
              : 'npc | Hesper Doyle | none | Guildmaster.';
          }
          return prompt.startsWith('You are the scribe') ? notesAnswer : 'Hesper Doyle waited.';
        },
      };
      await handler({
        transcribeAudioFile: async () => say(dockTalk),
        rungs: { scribe: [model], story: [model] },
      }).run(job());
      const names = (await records.listMemory('camp-1')).map((e) => e.name);
      expect(names).toEqual(expect.arrayContaining(['Hesper Doyle', 'Fennick Roe']));
    });

    it('fills a person from the notes line when the gap question fails too', async () => {
      const notesAnswer =
        '## Non-player characters\n- Fennick Roe: a dockhand who saw the fire and will talk for coin.';
      const model: Rung = {
        model: 'qwen',
        generate: async (prompt) => {
          if (prompt.startsWith('You keep the campaign memory')) return 'NONE';
          return prompt.startsWith('You are the scribe') ? notesAnswer : 'Told.';
        },
      };
      await handler({
        transcribeAudioFile: async () => say(dockTalk),
        rungs: { scribe: [model], story: [model] },
      }).run(job());
      const fennick = (await records.listMemory('camp-1')).find((e) => e.name === 'Fennick Roe');
      expect(fennick?.gist).toContain('dockhand');
    });

    it('still learns the memory when the first model aborts on it', async () => {
      const notesAnswer =
        '## Non-player characters\n- Fennick Roe: a dockhand who saw the fire and will talk for coin.';
      const first: Rung = {
        model: 'qwen',
        generate: async (prompt) => {
          if (prompt.startsWith('You keep the campaign memory'))
            throw new Error('ollama: prediction aborted, token repeat limit reached');
          return prompt.startsWith('You are the scribe') ? notesAnswer : 'Told.';
        },
      };
      const second: Rung = {
        model: 'llama',
        generate: async (prompt) =>
          prompt.startsWith('You keep the campaign memory')
            ? 'npc | Fennick Roe | none | Dockhand who saw the fire.'
            : prompt.startsWith('You are the scribe')
              ? notesAnswer
              : 'Told.',
      };
      await handler({
        transcribeAudioFile: async () => say(dockTalk),
        rungs: { scribe: [first, second], story: [first, second] },
      }).run(job());
      expect((await records.listMemory('camp-1')).map((e) => e.name)).toContain('Fennick Roe');
    });

    describe('a long session (0.8.3, the 10x stress run)', () => {
      const cast = Array.from(
        { length: 40 },
        (_, i) => `Person Number${String.fromCharCode(65 + (i % 26))}${i}`,
      );
      const longNotes = `## Non-player characters\n${cast.map((n) => `- ${n}: a dockhand who saw the fire on the quay.`).join('\n')}`;
      const longTalk = cast
        .map((n) => `${n} is a dockhand who saw the fire on the quay.`)
        .join(' ');
      const memoryRung = (seen: string[], tooLong: (prompt: string) => boolean): Rung => ({
        model: 'qwen',
        generate: async (prompt) => {
          if (prompt.startsWith('You keep the campaign memory')) {
            if (tooLong(prompt))
              throw new Error(
                'ollama request failed with status 400: {"error":"the prompt is longer than the context length currently available to the model"}',
              );
            seen.push(prompt);
            return cast
              .filter((n) => prompt.includes(`- ${n}:`))
              .slice(0, 30)
              .map((n) => `npc | ${n} | none | A dockhand who saw the fire.`)
              .join('\n');
          }
          return prompt.startsWith('You are the scribe') ? longNotes : 'Told.';
        },
      });

      it('splits the memory step when the model says the prompt is too long, and learns every person', async () => {
        const seen: string[] = [];
        const model = memoryRung(
          seen,
          (p) => cast.filter((n) => p.includes(`- ${n}:`)).length > 12,
        );
        await handler({
          transcribeAudioFile: async () => say(longTalk),
          rungs: { scribe: [model], story: [model] },
        }).run(job());
        const names = (await records.listMemory('camp-1')).map((e) => e.name);
        expect(names).toEqual(expect.arrayContaining(cast));
        expect(seen.length).toBeGreaterThan(1);
        expect(records.jobModels.get('j')?.repairs?.counts['memory-split']).toBeGreaterThan(0);
      });

      it('shows a later part what the earlier parts learned, so it keeps it', async () => {
        const asked: string[] = [];
        const notes =
          '## Non-player characters\n- Fennick Roe: a dockhand who saw the fire on the quay.\n- Hesper Doyle: a guildmaster who hired the party.\n- Fennick Roe: drank at the inn.';
        const model: Rung = {
          model: 'qwen',
          generate: async (prompt) => {
            if (prompt.startsWith('You keep the campaign memory')) {
              if ((prompt.match(/^- (Fennick Roe|Hesper Doyle):/gm) ?? []).length > 2)
                throw new Error('the prompt is longer than the context length currently available');
              asked.push(prompt);
              return prompt.includes('Hesper Doyle: a guildmaster')
                ? 'npc | Fennick Roe | none | A dockhand who saw the fire on the quay.\nnpc | Hesper Doyle | none | A guildmaster who hired the party.'
                : 'NONE';
            }
            return prompt.startsWith('You are the scribe') ? notes : 'Told.';
          },
        };
        await handler({
          transcribeAudioFile: async () =>
            say(
              'Fennick Roe is a dockhand who saw the fire on the quay. Hesper Doyle is a guildmaster who hired the party. Fennick Roe drank at the inn. '.repeat(
                4,
              ),
            ),
          rungs: { scribe: [model], story: [model] },
        }).run(job());
        const fennick = (await records.listMemory('camp-1')).find((e) => e.name === 'Fennick Roe');
        expect(fennick?.gist).toContain('saw the fire');
        const later = asked.find((p) => p.includes('- Fennick Roe: drank at the inn.'));
        expect(later).toMatch(/Already in the memory[\s\S]*Fennick Roe[^\n]*saw the fire/);
      });

      it('sends no memory prompt bigger than the window allows', async () => {
        records.aiSettings = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.llm.context', '2400');
        const seen: string[] = [];
        await handler({
          transcribeAudioFile: async () => say(longTalk),
          rungs: { scribe: [memoryRung(seen, () => false)], story: [memoryRung([], () => false)] },
        }).run(job());
        expect(seen.length).toBeGreaterThan(1);
        for (const p of seen) expect(Math.ceil(p.length / 3.5)).toBeLessThanOrEqual(2400);
        const names = (await records.listMemory('camp-1')).map((e) => e.name);
        expect(names).toEqual(expect.arrayContaining(cast));
      });

      it('records a memory update it could not make, so the operator sees it', async () => {
        const model = memoryRung([], () => true);
        await handler({
          transcribeAudioFile: async () => say(longTalk),
          rungs: { scribe: [model], story: [model] },
        }).run(job());
        expect((await records.getRecording(REC))?.status).toBe('processed');
        expect(records.jobModels.get('j')?.repairs?.counts['memory-lost']).toBe(1);
      });

      it('asks the memory step again after it fails, instead of losing the session (0.8.5)', async () => {
        let asks = 0;
        const flaky: Rung = {
          model: 'qwen',
          generate: async (prompt) => {
            if (prompt.startsWith('You keep the campaign memory')) {
              asks += 1;
              // The first pass refuses every sampling step (three asks); the second pass answers.
              return asks <= 3
                ? 'I could not do that.'
                : cast
                    .filter((n) => prompt.includes(`- ${n}:`))
                    .slice(0, 30)
                    .map((n) => `npc | ${n} | none | A dockhand who saw the fire.`)
                    .join('\n');
            }
            return prompt.startsWith('You are the scribe') ? longNotes : 'Told.';
          },
        };
        await handler({
          transcribeAudioFile: async () => say(longTalk),
          rungs: { scribe: [flaky], story: [flaky] },
        }).run(job());
        expect((await records.getRecording(REC))?.status).toBe('processed');
        expect(asks).toBeGreaterThan(3); // the first pass, then the second
        expect(records.jobModels.get('j')?.repairs?.counts['memory-retried']).toBe(1);
        expect(records.jobModels.get('j')?.repairs?.counts['memory-lost']).toBeUndefined();
      });

      it('never claims the memory was saved when the check itself fails', async () => {
        const lines: string[] = [];
        const model = memoryRung([], () => false);
        const applied = records.memoryApplied;
        let checks = 0;
        records.memoryApplied = async (id) => {
          checks += 1;
          if (checks > 1) throw new Error('Connection terminated unexpectedly');
          return applied(id);
        };
        records.saveMemory = async () => {
          throw new Error('Connection terminated unexpectedly');
        };
        await handler({
          transcribeAudioFile: async () => say(longTalk),
          rungs: { scribe: [model], story: [model] },
          log: (line) => void lines.push(line),
        }).run(job());
        expect((await records.getRecording(REC))?.status).toBe('processed');
        expect(lines.filter((l) => l.includes('campaign memory saved'))).toEqual([]);
        expect(records.jobModels.get('j')?.repairs?.counts['memory-retried']).toBe(1);
        expect(records.jobModels.get('j')?.repairs?.counts['memory-lost']).toBe(1);
      });
    });

    describe('a remote backend with fallback models (0.8.3)', () => {
      /** The 1080 over the network: each model answers, or aborts on the content when listed in `choking`. */
      const gpu = (
        choking: string[],
        asked: { model: string; temperature: number; prompt: string }[],
      ) =>
        (async (_url: string, init: RequestInit) => {
          const body = JSON.parse(init.body as string) as {
            model: string;
            temperature: number;
            messages: { content: string }[];
          };
          const prompt = body.messages[0]!.content;
          asked.push({ model: body.model, temperature: body.temperature, prompt });
          if (choking.includes(body.model))
            return new Response('prediction aborted, token repeat limit reached', { status: 500 });
          return new Response(
            JSON.stringify({ choices: [{ message: { content: answer(prompt) } }] }),
            { status: 200 },
          );
        }) as unknown as typeof fetch;
      const remoteSettings = () =>
        setAiSetting(
          setAiSetting(
            setAiSetting(
              setAiSetting(DEFAULT_AI_SETTINGS, 'ai.llm.kind', 'remote'),
              'ai.llm.url',
              'http://gpu:11434',
            ),
            'ai.llm.model',
            'qwen3.5:9b',
          ),
          'ai.llm.fallback-models',
          'llama3.1:8b,ministral-3:8b',
        );
      const run = async (
        choking: string[],
        attempts = 1,
      ): Promise<{
        asked: { model: string; temperature: number; prompt: string }[];
        local: string[];
      }> => {
        records.aiSettings = remoteSettings();
        const asked: { model: string; temperature: number; prompt: string }[] = [];
        const local: string[] = [];
        await handler({
          transcribeAudioFile: async () => say(talk),
          rungs: { scribe: [working(local)], story: [working(local)] },
          buildProviders: (settings, d) =>
            buildJobProviders(settings, { ...d, fetchImpl: gpu(choking, asked) }),
        }).run({ ...job(), attempts });
        return { asked, local };
      };

      it('moves to the next model on the 1080 when one chokes, never to local CPU', async () => {
        const { asked, local } = await run(['qwen3.5:9b']);
        expect(asked.some((a) => a.model === 'llama3.1:8b')).toBe(true);
        expect(local).toHaveLength(0);
        expect((await records.getRecording(REC))?.status).toBe('processed');
      });

      it('tries the choking model with safer sampling before moving on', async () => {
        const { asked } = await run(['qwen3.5:9b']);
        const temps = new Set(
          asked
            .filter((a) => a.model === 'qwen3.5:9b' && a.prompt.startsWith('You are the scribe'))
            .map((a) => a.temperature),
        );
        expect(temps.size).toBeGreaterThan(1);
      });

      it('has the tale reviewed on the 1080, never on local CPU', async () => {
        const { asked, local } = await run([]);
        expect(asked.some((a) => a.prompt.startsWith('You are checking a story'))).toBe(true);
        expect(local.some((p) => p.startsWith('You are checking a story'))).toBe(false);
      });

      it('starts a retry of the job on the next model on the 1080, not on local CPU', async () => {
        const { asked, local } = await run([], 2);
        expect(asked[0]?.model).toBe('llama3.1:8b');
        expect(local).toHaveLength(0);
      });

      it('stops asking a model that has choked twice in this job, and starts on the next one (0.8.3)', async () => {
        const { asked, local } = await run(['qwen3.5:9b']);
        const scribe = asked.filter((a) => !a.prompt.startsWith('You are checking a story'));
        const lastQwen = scribe.map((a) => a.model).lastIndexOf('qwen3.5:9b');
        // after qwen is retired, everything the scribe asks goes straight to llama
        expect(scribe.slice(lastQwen + 1).length).toBeGreaterThan(0);
        expect(scribe.slice(lastQwen + 1).every((a) => a.model === 'llama3.1:8b')).toBe(true);
        expect(records.jobModels.get('j')?.repairs?.counts['retired']).toBeGreaterThan(0);
        expect(local).toHaveLength(0);
      });

      it('never reaches local CPU with the fallback off, even when every model on the 1080 chokes (0.8.3)', async () => {
        const settings = setAiSetting(remoteSettings(), 'ai.fallback.enabled', 'false');
        records.aiSettings = settings;
        const asked: { model: string; temperature: number; prompt: string }[] = [];
        const local: string[] = [];
        await handler({
          transcribeAudioFile: async () => say(talk),
          rungs: { scribe: [working(local)], story: [working(local)] },
          buildProviders: (_s, d) =>
            buildJobProviders(settings, {
              ...d,
              fetchImpl: gpu(['qwen3.5:9b', 'llama3.1:8b', 'ministral-3:8b'], asked),
            }),
        })
          .run({ ...job(), attempts: 1 })
          .catch(() => undefined);
        expect(asked.length).toBeGreaterThan(0);
        expect(local).toHaveLength(0);
      });

      it('never sends the tale review to local CPU, even when every model on the 1080 chokes (0.8.3)', async () => {
        const { local } = await run(['qwen3.5:9b', 'llama3.1:8b', 'ministral-3:8b']);
        expect(local.length).toBeGreaterThan(0);
        expect(local.some((p) => p.startsWith('You are checking a story'))).toBe(false);
      });

      it('reaches local CPU only when every model on the 1080 chokes', async () => {
        const { local } = await run(['qwen3.5:9b', 'llama3.1:8b', 'ministral-3:8b']);
        expect(local.length).toBeGreaterThan(0);
      });
    });

    describe('a session that teaches memory nothing says why (0.8.3)', () => {
      const quiet = (memory: string, notes: string): Rung => ({
        model: 'qwen',
        generate: async (prompt) =>
          prompt.startsWith('You keep the campaign memory')
            ? memory
            : prompt.startsWith('You are the scribe')
              ? notes
              : 'Told.',
      });

      it('when the model found nothing to keep', async () => {
        const m = quiet('NONE', '## Events\n- The party rested and mended their gear.');
        await handler({
          transcribeAudioFile: async () => say(talk),
          rungs: { scribe: [m], story: [m] },
        }).run(job());
        const r = records.jobModels.get('j')?.repairs;
        expect(r?.counts['memory-empty']).toBe(1);
        expect(r?.memory).toMatch(/taught memory nothing: the model found nothing new/);
      });

      it('when the notes held nothing of note', async () => {
        const m = quiet('NONE', 'Nothing of note.');
        await handler({
          transcribeAudioFile: async () => say('Hi all.'),
          rungs: { scribe: [m], story: [m] },
        }).run(job());
        expect(records.jobModels.get('j')?.repairs?.memory).toMatch(/nothing of note/);
      });

      it('when the memory step failed, with the error', async () => {
        const m = quiet('I cannot do that.', '## Events\n- The party rested.');
        await handler({
          transcribeAudioFile: async () => say(talk),
          rungs: { scribe: [m], story: [m] },
        }).run(job());
        const r = records.jobModels.get('j')?.repairs;
        expect(r?.counts['memory-lost']).toBe(1);
        expect(r?.memory).toMatch(/^memory not updated: /);
      });

      it('says nothing when memory learned something', async () => {
        const m = quiet(
          'npc | Hesper Doyle | none | Hired the party.',
          '## Non-player characters\n- Hesper Doyle: hired the party at the Weavers Hall.',
        );
        await handler({
          transcribeAudioFile: async () => say(talk),
          rungs: { scribe: [m], story: [m] },
        }).run(job());
        expect(records.jobModels.get('j')?.repairs?.memory).toBeUndefined();
      });
    });

    it('records nothing about repairs when nothing needed repairing', async () => {
      const good: Rung = {
        model: 'llama',
        generate: async (prompt) =>
          prompt.startsWith('You keep the campaign memory')
            ? 'npc | Hesper Doyle | none | Hired the party at the Weavers Hall.'
            : answer(prompt),
      };
      await handler({
        transcribeAudioFile: async () => say(dockTalk),
        rungs: { scribe: [good], story: [good] },
      }).run(job());
      expect(records.jobModels.get('j')?.repairs).toBeUndefined();
    });
  });
});

describe('character state in the tales (0.9.3)', () => {
  const state = (current: number, used: number) => ({
    level: 5,
    hp: { current, max: 48, temp: 0 },
    conditions: current < 48 ? ['poisoned'] : [],
    deathSaves: { successes: 0, failures: 0, stable: false },
    limited: [{ name: 'Rage', used, max: 3 }],
    slots: [],
    hitDiceUsed: 0,
    inspiration: false,
    appearance: { eyes: 'Amber', hair: 'long\nand black' },
  });

  beforeEach(async () => {
    records.players.set('camp-1', ['bob']);
    for (const [at, event] of [
      [0, 'started'],
      [1000, 'paused'],
      [1500, 'resumed'],
      [9000, 'stopped'],
    ] as const) {
      await records.addRecordingEvent({ recordingId: REC, at, event });
    }
    records.stateHistories.set(REC, [
      {
        characterId: 'c1',
        userId: 'bob',
        // the sheet's name, which the transcript does not use
        name: 'Thrain',
        start: state(48, 0),
        end: state(4, 3),
      },
    ]);
  });

  it('no exact line reaches any prompt, on a first run or a retry', async () => {
    let tales = 0;
    const flaky = async (prompt: string) => {
      prompts.push(prompt);
      if (prompt.startsWith('You are the bard') && ++tales === 1) throw new Error('GPU fell over');
      if (prompt.startsWith('You keep the campaign memory')) return 'NONE';
      if (prompt.startsWith('Name this session')) return '';
      return prompt.startsWith('You are the scribe') ? '## Events\n- a bell' : 'The bell rang.';
    };
    await expect(handler({ localGenerate: flaky }).run(job())).rejects.toThrow('GPU fell over');
    await handler({ localGenerate: flaky }).run(job());

    for (const prompt of prompts) expect(prompt).not.toMatch(/4\/48|3\/3|Rage/);
    const hinted = prompts.filter((p) => p.includes('Thrain: barely standing'));
    expect(hinted.every((p) => p.startsWith('You are the bard'))).toBe(true);
    expect(hinted.every((p) => p.includes('Thrain: eyes Amber; hair long and black'))).toBe(true);
    // the session's tale (both attempts) and bob's own; no chapter, brief, notes or memory
    expect(hinted).toHaveLength(3);
    for (const prompt of prompts.filter((p) => p.includes('of this session')))
      if (/part \d of \d/.test(prompt)) expect(prompt).not.toContain('Thrain');
  });

  it('gives a character\u2019s own tale only that character', async () => {
    records.stateHistories.get(REC)!.push({
      characterId: 'c2',
      // spoke this session, so the session tale may tell of them
      userId: 'alice',
      name: 'Vex',
      start: state(48, 0),
      end: state(20, 0),
    });
    await handler().run(job());
    const own = prompts.filter((p) => p.startsWith('You are the bard') && p.includes('Thrain'));
    expect(own.filter((p) => p.includes('Vex'))).toHaveLength(1); // the session's tale
    expect(own).toHaveLength(2);
  });
});

describe('who the session tale may mention (0.9.3)', () => {
  it('gives no hint or appearance for a player who was not there', async () => {
    records.players.set('camp-1', ['bob', 'away']);
    records.stateHistories.set(REC, [
      {
        characterId: 'c2',
        userId: 'away',
        name: 'Vex',
        end: {
          level: 5,
          hp: { current: 20, max: 48, temp: 0 },
          conditions: [],
          deathSaves: { successes: 0, failures: 0, stable: false },
          limited: [],
          slots: [],
          hitDiceUsed: 0,
          inspiration: false,
          appearance: { eyes: 'Violet' },
        },
      },
    ]);
    await handler().run(job());
    for (const prompt of prompts) expect(prompt).not.toContain('Vex');
  });
});

describe('the portrait look at play', () => {
  it('is queued after the tales, and a failing queue does not fail the job', async () => {
    const queued: string[] = [];
    await handler({
      enqueuePortraitPlay: async (id) => {
        queued.push(id);
        expect((await records.getRecording(id))?.status).toBe('processed');
        throw new Error('queue gone');
      },
    }).run(job());
    expect(queued).toEqual([REC]);
    expect(records.notified).toEqual([REC]);
  });
});

describe('portraits in the tales (0.9.3)', () => {
  const SECRET = 'Sold her brother to Vecna';
  let portraits: MemoryPortraitStore;

  beforeEach(async () => {
    records.players.set('camp-1', ['alice', 'bob', 'cat']);
    await records.putTrack(track('t-cat', 'cat'));
    portraits = new MemoryPortraitStore();
    for (const [id, userId] of [
      ['c-a', 'alice'],
      ['c-b', 'bob'],
      ['c-c', 'cat'],
    ] as const) {
      const name = userId.toUpperCase();
      portraits.characters.push({
        id,
        campaignId: 'camp-1',
        userId,
        name,
        race: null,
        className: null,
      });
      await portraits.putStory(id, { backstory: SECRET }, 'h');
      await portraits.markRead(id, 'h', [`hook: ${SECRET}`], false);
      await portraits.replaceSheetLines(id, [`${name} first habit`, `${name} second habit`]);
      for (const l of await portraits.lines(id)) await portraits.approveLine(l.id);
    }
    for (const [at, event] of [
      [0, 'started'],
      [1000, 'paused'],
      [1500, 'resumed'],
      [9000, 'stopped'],
    ] as const) {
      await records.addRecordingEvent({ recordingId: REC, at, event });
    }
  });

  const bard = () => prompts.filter((p) => p.startsWith('You are the bard'));
  const habits = (p: string) => p.match(/\w+ (first|second) habit/g) ?? [];
  const sessionTale = () => bard().find((p) => p.includes('title of the session'))!;

  it('gives a character’s tale their whole portrait, and the session one line from two', async () => {
    await handler({ portraits }).run(job());
    const bobs = bard().find((p) => habits(p).filter((h) => h.startsWith('BOB')).length === 2)!;
    expect(habits(bobs)).toEqual(['BOB first habit', 'BOB second habit']);
    const inSession = habits(sessionTale());
    expect(inSession).toHaveLength(2);
    expect(new Set(inSession.map((h) => h.split(' ')[0])).size).toBe(2);
  });

  it('picks the same two on a retry', async () => {
    await handler({ portraits }).run(job());
    const first = habits(sessionTale());
    expect(first).toHaveLength(2);
    records.summaries.clear();
    prompts.length = 0;
    await handler({ portraits }).run(job());
    expect(habits(sessionTale())).toEqual(first);
  });

  it('keeps chapters, the brief, the notes and memory without it', async () => {
    await handler({ portraits }).run(job());
    for (const p of prompts.filter(
      (p) => !p.startsWith('You are the bard') || /part \d of \d/.test(p),
    ))
      expect(p).not.toContain('habit');
  });

  it('lets no secret reach a prompt or a summary, on a first run or a retry', async () => {
    let tales = 0;
    const flaky = async (prompt: string) => {
      prompts.push(prompt);
      if (prompt.startsWith('You are the bard') && ++tales === 1) throw new Error('GPU fell over');
      if (prompt.startsWith('You keep the campaign memory')) return 'NONE';
      if (prompt.startsWith('Name this session')) return '';
      return prompt.startsWith('You are the scribe') ? '## Events\n- a bell' : 'The bell rang.';
    };
    const run = () => handler({ portraits, localGenerate: flaky }).run(job());
    await expect(run()).rejects.toThrow('GPU fell over');
    await run();
    for (const p of prompts) expect(p).not.toContain('Vecna');
    for (const s of records.summaries.values()) expect(s.text).not.toContain('Vecna');
  });

  it('gives no portrait to a tale two characters of one name share', async () => {
    await records.putTrack(track('t-bob', 'bob', { speakerName: 'CAT' }));
    portraits.characters.find((c) => c.id === 'c-b')!.name = 'CAT';
    await handler({ portraits }).run(job());
    for (const p of bard().filter((p) => !p.includes('title of the session')))
      expect(habits(p).filter((h) => h.startsWith('BOB') || h.startsWith('CAT'))).toEqual([]);
  });

  it('tells the bard nothing from a sheet that nobody has accepted', async () => {
    for (const id of ['c-a', 'c-b', 'c-c']) {
      for (const l of await portraits.lines(id)) await portraits.removeLine(l.id);
      await portraits.replaceSheetLines(id, [`${id} waiting habit`]);
    }
    await handler({ portraits }).run(job());
    expect(bard().length).toBeGreaterThan(0);
    for (const p of prompts) expect(p).not.toContain('waiting habit');
  });

  it('writes the tales when the portraits cannot be read', async () => {
    portraits.campaignCharacters = async () => {
      throw new Error('database gone');
    };
    await handler({ portraits }).run(job());
    expect((await records.getRecording(REC))?.status).toBe('processed');
  });
});
