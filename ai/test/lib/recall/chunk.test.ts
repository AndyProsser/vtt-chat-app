import { describe, expect, it } from 'vitest';

import { chunkChat, chunkMarkdown, chunkTranscript } from '../../../src/lib/recall/chunk.js';

const words = (n: number, w = 'word') => Array.from({ length: n }, () => w).join(' ');

describe('chunkTranscript', () => {
  const lines = Array.from({ length: 12 }, (_, i) => ({
    trackId: i % 2 ? 'track-b' : 'track-a',
    speaker: i % 2 ? 'Bea' : 'Al',
    startMs: i * 1000,
    text: `${words(49)} line${i}`,
  }));

  it('cuts ~200-word windows on an utterance boundary, the next starting with the last utterance', () => {
    const windows = chunkTranscript(lines);
    expect(windows.length).toBeGreaterThan(2);
    expect(windows[0]!.text.split(/\s+/).length).toBeGreaterThanOrEqual(200);
    expect(windows[0]!.text).toContain('Al: ');
    const lastOfFirst = windows[0]!.text.split('\n').at(-1)!;
    expect(windows[1]!.text.split('\n')[0]).toBe(lastOfFirst);
    expect(windows[1]!.startMs).toBeGreaterThan(windows[0]!.startMs);
  });

  it('lists every track in a window', () => {
    expect(chunkTranscript(lines)[0]!.trackIds.sort()).toEqual(['track-a', 'track-b']);
  });

  it('orders lines by time and skips blank ones', () => {
    const w = chunkTranscript([
      { trackId: 't', speaker: 'B', startMs: 2000, text: 'second' },
      { trackId: 't', speaker: 'A', startMs: 1000, text: 'first' },
      { trackId: 't', speaker: 'C', startMs: 1500, text: '   ' },
    ]);
    expect(w).toEqual([{ startMs: 1000, text: 'A: first\nB: second', trackIds: ['t'] }]);
  });
});

describe('chunkMarkdown', () => {
  it('gives one chunk per section, splitting a long section at paragraphs', () => {
    const md = `## NPCs\n\nOsric sells maps.\n\n## Places\n\n${words(200, 'a')}\n\n${words(200, 'b')}`;
    const chunks = chunkMarkdown(md);
    expect(chunks.map((c) => c.heading)).toEqual(['NPCs', 'Places', 'Places']);
    expect(chunks[0]!.text).toBe('Osric sells maps.');
  });
});

describe('chunkChat', () => {
  it('groups a minute of table chat into one passage, keeping the message ids', () => {
    const out = chunkChat([
      { id: 'm1', at: 60_000, name: 'Pat', text: 'hello' },
      { id: 'm2', at: 90_000, name: 'Dee', text: 'welcome' },
      { id: 'm3', at: 130_000, name: 'Pat', text: 'bye' },
    ]);
    expect(out).toEqual([
      {
        at: 60_000,
        ids: ['m1', 'm2'],
        text: 'Pat: hello\nDee: welcome',
        recordingId: null,
        atMs: null,
      },
      { at: 130_000, ids: ['m3'], text: 'Pat: bye', recordingId: null, atMs: null },
    ]);
  });

  it('never lets one passage span two sessions, and keeps where the first line fell', () => {
    const out = chunkChat([
      { id: 'a', at: 60_000, name: 'Pat', text: 'last', recordingId: 'r1', atMs: 5_000 },
      { id: 'b', at: 61_000, name: 'Dee', text: 'first', recordingId: 'r2', atMs: 100 },
    ]);
    expect(out.map((c) => [c.ids, c.recordingId, c.atMs])).toEqual([
      [['a'], 'r1', 5_000],
      [['b'], 'r2', 100],
    ]);
  });
});
