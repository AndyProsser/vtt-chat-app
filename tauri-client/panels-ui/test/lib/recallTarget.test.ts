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
  it('opens DM Notes at the heading it came from', async () => {
    const t = recallTarget(passage({ source: 'dm-notes', ref: 'Secrets' }))!;
    await t.open();
    expect(calls).toEqual([['panel_open', { name: 'campaign' }]]);
    expect(takeNotesHeading()).toBe('Secrets');
  });
  it('opens the session, on its notes for a scribe note or the DM brief', async () => {
    await recallTarget(passage({ source: 'notes', recordingId: 'r1' }))!.open();
    await recallTarget(passage({ source: 'dm-summary', recordingId: 'r2' }))!.open();
    await recallTarget(passage({ source: 'transcript', recordingId: 'r3' }))!.open();
    expect(calls).toEqual([
      ['session_view_open', { id: 'r1', tab: 'notes' }],
      ['session_view_open', { id: 'r2', tab: 'notes' }],
      ['session_view_open', { id: 'r3', tab: null }],
    ]);
  });
  it('has nowhere to open chat, lore, or a handout with no id', () => {
    expect(recallTarget(passage({ source: 'chat' }))).toBeNull();
    expect(recallTarget(passage({ source: 'lore', ref: 'i1' }))).toBeNull();
    expect(recallTarget(passage({ source: 'handout', ref: null }))).toBeNull();
  });
});
