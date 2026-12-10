import { describe, expect, it } from 'vitest';

import { planChapters } from '../../../src/lib/chapters.js';
import { NOTHING_OF_NOTE, isThin, spokenWords } from '../../../src/lib/quality/contentGate.js';
import type { RecordingEvent, Utterance } from '../../../src/types/index.js';

const line = (words: number, startMs = 0, seconds = 1): Utterance => ({
  speaker: { id: 'dm', name: 'Hollis' },
  startMs,
  endMs: startMs + seconds * 1000,
  text: Array.from({ length: words }, (_, i) => `word${i}`).join(' '),
});
const scene = (at: number, name: string): RecordingEvent =>
  ({ at, event: 'scene', detail: { action: 'start', sceneId: name, name } }) as RecordingEvent;

describe('isThin', () => {
  it('is thin for nothing, one line and 59 words, not for 60', () => {
    expect(isThin([])).toBe(true);
    expect(isThin([line(12)])).toBe(true);
    expect(isThin([line(59)])).toBe(true);
    expect(isThin([line(60)])).toBe(false);
    expect(spokenWords([line(5), line(7)])).toBe(12);
  });

  it('is not thin when a lot of speech is in few words (a long, slow scene)', () => {
    expect(isThin([line(20, 0, 60)])).toBe(false);
  });

  it('has a plain line for a thin stretch', () => {
    expect(NOTHING_OF_NOTE).toBe('Nothing of note.');
  });
});

describe('planChapters with a thin opening', () => {
  it('folds one opening line before the first scene into that scene, so there is one chapter', () => {
    const chapters = planChapters({
      startedAt: 0,
      events: [scene(15_000, 'Market')],
      utterances: [line(20, 0, 8), line(200, 16_000, 80)],
    });
    expect(chapters).toEqual([
      { number: 1, startMs: 0, endMs: Number.POSITIVE_INFINITY, title: 'Market' },
    ]);
  });

  it('keeps a first chapter that holds a real stretch of talk', () => {
    const chapters = planChapters({
      startedAt: 0,
      events: [scene(120_000, 'Crypt')],
      utterances: [line(300, 0, 100), line(100, 121_000, 60)],
    });
    expect(chapters).toHaveLength(2);
  });
});
