import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  addLoreFile,
  answerLore,
  archiveNote,
  buildPill,
  buildLabel,
  extensionFor,
  pickMimeType,
  recordingName,
  sourceState,
} from '../../../src/lib/phone/lore.js';
import type { LoreSource } from '@vtt-chat-app/shared';

const source = (over: Partial<LoreSource>): LoreSource => ({
  id: 's',
  title: 't',
  kind: 'paste',
  status: 'ready',
  built: false,
  createdAt: 0,
  updatedAt: 0,
  ...over,
});

describe('naming a recording', () => {
  it('is the date and time, with nothing a file name cannot hold', () => {
    const at = new Date(2026, 11, 17, 8, 7);
    expect(recordingName(at, 'audio/webm;codecs=opus')).toBe('Voice note, 17 Dec 8.07.webm');
    expect(recordingName(at, 'audio/mp4')).toBe('Voice note, 17 Dec 8.07.m4a');
  });

  it.each([
    ['audio/webm;codecs=opus', 'webm'],
    ['audio/mp4', 'm4a'],
    ['audio/ogg;codecs=opus', 'ogg'],
    ['', 'webm'],
  ])('%s is a .%s', (mime, ext) => expect(extensionFor(mime)).toBe(ext));
});

describe('choosing what to record in', () => {
  it('takes Opus where there is Opus, and MP4 on Safari', () => {
    expect(pickMimeType(() => true)).toBe('audio/webm;codecs=opus');
    expect(pickMimeType((t) => t.startsWith('audio/mp4'))).toBe('audio/mp4');
    expect(pickMimeType(() => false)).toBeUndefined();
  });
});

describe('what a source says about itself', () => {
  it.each([
    [source({ kind: 'audio', status: 'reading' }), 'Transcribing'],
    [source({ kind: 'pdf', status: 'reading' }), 'Reading'],
    [source({ status: 'failed' }), "Couldn't be read"],
    [source({ kind: 'pdf', status: 'no-text' }), 'No text found'],
    [source({ kind: 'image', status: 'no-text' }), 'New'],
    [source({ kind: 'image', status: 'no-text', built: true }), 'Transmuted'],
    [source({}), 'New'],
    [source({ built: true }), 'Transmuted'],
  ])('%o is %s', (s, label) => expect(sourceState(s).label).toBe(label));
});

describe('the Build button', () => {
  it('counts what it will read', () => {
    expect(buildLabel([source({}), source({ kind: 'image', status: 'no-text' })], null)).toEqual({
      label: 'Transmute 2 new sources',
      enabled: true,
    });
    expect(buildLabel([source({}), source({ built: true })], null).label).toBe(
      'Transmute 1 new source',
    );
  });

  it('is off with nothing new, and while a build runs', () => {
    expect(buildLabel([source({ built: true })], null).enabled).toBe(false);
    expect(buildLabel([source({ status: 'reading' })], null).enabled).toBe(false);
    expect(buildLabel([source({})], { id: 'b', status: 'running', done: 1, total: 3 })).toEqual({
      label: 'Transmuting, 1 of 3…',
      enabled: false,
    });
    expect(buildLabel([source({})], { id: 'b', status: 'queued', done: 0, total: 0 }).label).toBe(
      'Transmuting…',
    );
  });
});

describe('talking to the server', () => {
  const calls: { url: string; init: RequestInit }[] = [];
  beforeEach(() => {
    calls.length = 0;
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(
        new Response(JSON.stringify({ source: source({ id: 'new' }) }), { status: 201 }),
      );
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sends a file as its own bytes, named in the query', async () => {
    const made = await addLoreFile('c1', new File(['x'], 'Voice note, 17 Dec 8.07.m4a'));
    expect(made.id).toBe('new');
    expect(calls[0]?.url).toBe(
      '/api/campaigns/c1/lore/sources?name=Voice%20note%2C%2017%20Dec%208.07.m4a',
    );
    expect((calls[0]?.init.headers as Record<string, string>)['X-VTT-Client']).toBe('web');
  });

  it('answers a suggestion', async () => {
    await answerLore('c1', 'i1', { answer: 'accept', pick: 1 });
    expect(calls[0]?.url).toBe('/api/campaigns/c1/lore/review/i1');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ answer: 'accept', pick: 1 });
  });
});

describe('archiveNote', () => {
  const DAY = 86_400_000;
  it('says how long an archived source has left, in plain days', () => {
    expect(archiveNote(10 * DAY + 5, 0)).toBe('Deleted in 11 days');
    expect(archiveNote(DAY, 0)).toBe('Deleted tomorrow');
    expect(archiveNote(DAY / 2, 0)).toBe('Deleted today');
    expect(archiveNote(0, DAY)).toBe('Deleted today');
  });
  it('says so when the server keeps them until the DM deletes them', () => {
    expect(archiveNote(null, 0)).toBe('Kept until you delete it');
  });
});

describe('buildPill', () => {
  const b = (over: object) => ({
    id: 'b',
    status: 'done' as const,
    done: 0,
    total: 0,
    createdAt: 0,
    waiting: 0,
    sources: [],
    ...over,
  });
  it('says how much is left to review, or that it is reviewed', () => {
    expect(buildPill(b({ waiting: 4 }))).toEqual({ label: '4 to review', color: 'violet' });
    expect(buildPill(b({}))).toEqual({ label: 'Reviewed', color: 'green' });
  });
  it('shows progress while reading, and a build that did not finish', () => {
    expect(buildPill(b({ status: 'running', done: 2, total: 5 })).label).toBe('Reading 2/5');
    expect(buildPill(b({ status: 'queued' })).label).toBe('Waiting');
    expect(buildPill(b({ status: 'failed' })).color).toBe('red');
  });
});
