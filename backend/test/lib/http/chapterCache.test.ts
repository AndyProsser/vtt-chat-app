import { MemoryRecordsStore, type Recording, type RecordingEvent } from '@vtt-chat-app/ai';
import { describe, expect, it, vi } from 'vitest';
import { ChapterCache } from '../../../src/lib/http/chapterCache.js';

const recording: Recording = {
  id: 'r1',
  campaignId: 'c1',
  startedAt: 1_000,
  stoppedAt: 100_000,
  status: 'processed',
};

async function setup() {
  const records = new MemoryRecordsStore();
  await records.putRecording(recording);
  await records.putTrack({
    id: 't1',
    recordingId: 'r1',
    speakerId: 'u1',
    speakerName: 'Sam',
    filePath: '/out/t1.ogg',
    startOffsetMs: 0,
    private: false,
    transcribedAt: null,
  });
  await records.saveTrackTranscript('t1', [{ startMs: 0, endMs: 1_000, text: 'Hello' }], 5_000);
  const events: RecordingEvent[] = [
    { recordingId: 'r1', at: 1_000, event: 'started' },
    { recordingId: 'r1', at: 50_000, event: 'paused' },
    { recordingId: 'r1', at: 60_000, event: 'resumed' },
  ];
  return { records, events };
}

describe('ChapterCache', () => {
  it('reads the transcript once while nothing changes', async () => {
    const { records, events } = await setup();
    const read = vi.spyOn(records, 'listTranscripts');
    const cache = new ChapterCache(records);
    const first = await cache.chapters(recording, events);
    const second = await cache.chapters(recording, events);
    expect(second).toBe(first);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('plans again after a new event or a re-transcribed track', async () => {
    const { records, events } = await setup();
    const read = vi.spyOn(records, 'listTranscripts');
    const cache = new ChapterCache(records);
    await cache.chapters(recording, events);
    await cache.chapters(recording, [
      ...events,
      { recordingId: 'r1', at: 90_000, event: 'paused' },
    ]);
    expect(read).toHaveBeenCalledTimes(2);
    await records.saveTrackTranscript('t1', [{ startMs: 0, endMs: 1_000, text: 'Hi' }], 9_000);
    await cache.chapters(recording, events);
    expect(read).toHaveBeenCalledTimes(3);
  });
});
