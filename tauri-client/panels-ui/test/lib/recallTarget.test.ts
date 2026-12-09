import type { RecallPassage } from '@vtt-chat-app/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: [string, Record<string, unknown> | undefined][] = [];
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (command: string, args?: Record<string, unknown>) => {
    calls.push([command, args]);
    return null;
  }),
}));

import { takeNotesHeading } from '../../src/lib/notesRequest.js';
import { takeView } from '../../src/lib/viewRequest.js';
import { recallTarget } from '../../src/lib/recallTarget.js';

const passage = (over: Partial<RecallPassage>): RecallPassage => ({
  id: 'p',
  source: 'chat',
  label: 'x',
  recordingId: null,
  atMs: null,
  ref: null,
  snippet: 's',
  match: 'words',
  ...over,
});

beforeEach(() => {
  calls.length = 0;
  localStorage.clear();
});

describe('where a Recall result opens', () => {
  it('opens a handout in its own window', async () => {
    const t = recallTarget(passage({ source: 'handout', ref: 'h1' }))!;
    expect(t.label).toBe('Open handout');
    await t.open();
    expect(calls).toEqual([['handout_view_open', { id: 'h1' }]]);
  });
  it('opens a tale on the tab its kind belongs to', async () => {
    const open = async (ref: string) => {
      calls.length = 0;
      await recallTarget(passage({ source: 'tale', recordingId: 'r1', ref }))!.open();
      return calls;
    };
    expect(await open('session:')).toEqual([['session_view_open', { id: 'r1', tab: 'tale' }]]);
    expect(await open('chapter:2')).toEqual([['session_view_open', { id: 'r1', tab: 'story' }]]);
    expect(await open('character:Mira')).toEqual([
      ['session_view_open', { id: 'r1', tab: 'heroes' }],
    ]);
  });
  it('opens DM Notes at the heading it came from', async () => {
    const t = recallTarget(passage({ source: 'dm-notes', ref: 'Secrets' }))!;
    await t.open();
    expect(calls).toEqual([['panel_open', { name: 'campaign' }]]);
    expect(takeNotesHeading()).toBe('Secrets');
  });
  it('opens the session, on its notes for a scribe note or the DM brief', async () => {
    await recallTarget(passage({ source: 'notes', recordingId: 'r1' }))!.open();
    await recallTarget(passage({ source: 'dm-summary', recordingId: 'r2' }))!.open();
    expect(calls).toEqual([
      ['session_view_open', { id: 'r1', tab: 'notes' }],
      ['session_view_open', { id: 'r2', tab: 'notes' }],
    ]);
  });
  it('opens a transcript moment on the transcript at its time', async () => {
    const t = recallTarget(passage({ source: 'transcript', recordingId: 'r3', atMs: 4442000 }))!;
    expect(t.label).toBe('Open session at 1:14:02');
    await t.open();
    expect(calls).toEqual([['session_view_open', { id: 'r3', tab: 'transcript' }]]);
    expect(takeView('transcript', 'r3')).toBe(4442000);
  });
  it('opens a handout PDF at the page, and a DM Notes PDF at its page in its preview', async () => {
    const h = recallTarget(passage({ source: 'handout', ref: 'h1', mediaId: 'm1', page: 3 }))!;
    expect(h.label).toBe('Open handout, page 3');
    await h.open();
    expect(takeView('pdf', 'h1')).toBe(3);
    const n = recallTarget(passage({ source: 'dm-notes', ref: null, mediaId: 'm2', page: 5 }))!;
    expect(n.label).toBe('Open PDF in DM Notes, page 5');
    await n.open();
    expect(takeView('pdf', 'm2')).toBe(5);
    expect(takeView('notes-file', '')).toBe('m2');
  });
  it('has nowhere to open chat, lore, or a handout with no id', () => {
    expect(recallTarget(passage({ source: 'chat' }))).toBeNull();
    expect(recallTarget(passage({ source: 'lore', ref: 'i1' }))).toBeNull();
    expect(recallTarget(passage({ source: 'handout', ref: null }))).toBeNull();
  });
});
