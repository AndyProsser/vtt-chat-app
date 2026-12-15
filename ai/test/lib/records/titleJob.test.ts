import { beforeEach, describe, expect, it } from 'vitest';

import type { Job } from '../../../src/types/index.js';
import { NO_SPEECH_TEXT } from '../../../src/lib/records/briefLinks.js';
import { MemoryRecordsStore } from '../../../src/lib/records/memoryRecordsStore.js';
import { createTitleTaleHandler, TITLE_TALE_JOB } from '../../../src/lib/records/titleJob.js';

const job: Job = {
  id: 'j',
  kind: TITLE_TALE_JOB,
  recordingId: 'r1',
  state: 'running',
  attempts: 1,
  maxAttempts: 5,
  runAfter: 0,
  lockedUntil: null,
  lastError: null,
  createdAt: 0,
  updatedAt: 0,
};

let records: MemoryRecordsStore;
let asked: number;
const handler = (answer = 'The Sunken Bell') =>
  createTitleTaleHandler({
    records,
    localGenerate: async () => {
      asked += 1;
      return answer;
    },
  });
const tale = (text: string) =>
  records.putSummary({
    recordingId: 'r1',
    kind: 'session',
    subject: '',
    visibility: 'members',
    text,
    modelCalls: 3,
    createdAt: 7,
  });
const stored = () => records.getSummary('r1', 'session', '');

beforeEach(async () => {
  records = new MemoryRecordsStore();
  asked = 0;
  await records.putRecording({
    id: 'r1',
    campaignId: 'c',
    startedAt: 1,
    stoppedAt: 2,
    status: 'processed',
  });
});

describe('title-tale handler', () => {
  it('titles an untitled tale, keeping its words, visibility and date', async () => {
    await tale('The bell rang.');
    await handler().run(job);
    expect(await stored()).toMatchObject({
      text: '# The Sunken Bell\n\nThe bell rang.',
      visibility: 'members',
      createdAt: 7,
      modelCalls: 4,
    });
  });

  it.each([['# Already Named\n\nThe bell rang.'], [NO_SPEECH_TEXT]])(
    'leaves %j alone and asks no model',
    async (text) => {
      await tale(text);
      await handler().run(job);
      expect((await stored())?.text).toBe(text);
      expect(asked).toBe(0);
    },
  );

  it('does nothing for a session that is not processed or has no tale', async () => {
    await handler().run(job);
    await records.setRecordingStatus('r1', 'processing');
    await tale('The bell rang.');
    await handler().run(job);
    expect((await stored())?.text).toBe('The bell rang.');
    expect(asked).toBe(0);
  });
});
