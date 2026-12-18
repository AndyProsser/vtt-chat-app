import { beforeEach, describe, expect, it } from 'vitest';

import { nudgeThin } from '../../../src/lib/portrait/nudge.js';
import type { PortraitCharacter } from '../../../src/lib/portrait/store.js';
import { parsePortraitAnswer } from '../../../src/lib/portrait/parse.js';
import { createPortraitPlayHandler } from '../../../src/lib/portrait/playJob.js';
import { createPortraitReadHandler } from '../../../src/lib/portrait/readJob.js';
import { MemoryPortraitStore } from '../../../src/lib/portrait/memoryStore.js';
import { PORTRAIT_PLAY_JOB, PORTRAIT_READ_JOB } from '../../../src/lib/portrait/jobs.js';
import { MemoryRecordsStore } from '../../../src/lib/records/memoryRecordsStore.js';
import type { Job } from '../../../src/types/index.js';

const job = (kind: string, over: Partial<Job> = {}): Job =>
  ({
    id: 'j',
    kind,
    recordingId: null,
    campaignId: 'camp',
    state: 'running',
    attempts: 1,
    maxAttempts: 5,
    runAfter: 0,
    lockedUntil: null,
    lastError: null,
    ...over,
  }) as Job;

/** Enough writing to be worth reading. */
const LONG = 'Then came a long and quiet year of odd jobs on the road. '.repeat(3);

let records: MemoryRecordsStore;
let portraits: MemoryPortraitStore;
let prompts: string[];
let answer: string;

const deps = () => ({
  records,
  portraits,
  localGenerate: async (prompt: string) => {
    prompts.push(prompt);
    return answer;
  },
  now: () => 100,
});
const read = () => createPortraitReadHandler(deps()).run(job(PORTRAIT_READ_JOB));
const play = (recordingId: string) =>
  createPortraitPlayHandler(deps()).run(job(PORTRAIT_PLAY_JOB, { recordingId }));
const texts = async (id = 'thrain') => (await portraits.lines(id)).map((l) => l.text);

beforeEach(async () => {
  records = new MemoryRecordsStore();
  portraits = new MemoryPortraitStore();
  prompts = [];
  answer = '';
  portraits.characters.push(
    {
      id: 'thrain',
      campaignId: 'camp',
      userId: 'bob',
      name: 'Thrain',
      race: 'Dwarf',
      className: 'Fighter',
    },
    {
      id: 'other',
      campaignId: 'camp',
      userId: 'cat',
      name: 'Thrain',
      race: 'Elf',
      className: 'Bard',
    },
    { id: 'dms', campaignId: 'camp', userId: 'dee', name: 'Old Hero', race: null, className: null },
  );
  records.players.set('camp', ['bob', 'cat']);
});

describe('parsePortraitAnswer', () => {
  it('ignores prose and unknown markers', () => {
    expect(
      parsePortraitAnswer(
        'Here you go:\n- LINE: "Hums at night"\n**HOOK:** owes a debt\nTHIN: no\nSEEN: 2\nNOTE: x\n',
      ),
    ).toEqual({ lines: ['Hums at night'], hooks: ['owes a debt'], thin: false, seen: ['2'] });
    expect(parsePortraitAnswer('I cannot help with that.')).toEqual({
      lines: [],
      hooks: [],
      thin: null,
      seen: [],
    });
  });
});

describe('reading the sheet', () => {
  beforeEach(async () => {
    await portraits.putStory('thrain', { backstory: `Fled the wrath of Vecna. ${LONG}` }, 'h1');
  });

  it('writes lines and hooks, and marks the story read', async () => {
    answer = 'LINE: Watches fires too long\nHOOK: Vecna is looking\nTHIN: no';
    await read();
    expect(await texts()).toEqual(['Watches fires too long']);
    expect(await portraits.getStory('thrain')).toMatchObject({
      hooks: ['Vecna is looking'],
      readHash: 'h1',
      thin: false,
    });
    expect(prompts[0]).toContain('Fled the wrath of Vecna.');
  });

  it('changes nothing on an empty answer, and reads it again next time', async () => {
    await portraits.replaceSheetLines('thrain', ['kept']);
    answer = 'Sorry, I cannot.';
    await read();
    expect(await texts()).toEqual(['kept']);
    expect((await portraits.getStory('thrain'))?.readHash).toBe('');
  });

  it('drops a leaking line, and keeps the old lines when none survive', async () => {
    answer = 'LINE: Flinches at vecna\nLINE: Sleeps lightly';
    await read();
    expect(await texts()).toEqual(['Sleeps lightly']);
    await portraits.putStory('thrain', { backstory: `Now Vecna knows. ${LONG}` }, 'h2');
    answer = 'LINE: Speaks of Vecna';
    await read();
    expect(await texts()).toEqual(['Sleeps lightly']);
  });

  it('is told what it found before, so it can say what is new', async () => {
    answer = 'HOOK: a sister in the city\nLINE: Sleeps lightly';
    await read();
    await portraits.putStory('thrain', { backstory: `More. ${LONG}` }, 'h2');
    await read();
    expect(prompts[1]).toContain('a sister in the city');
  });

  it('asks no model about a sheet with a few words on it, and calls it thin', async () => {
    await portraits.replaceSheetLines('thrain', ['made up']);
    await portraits.putStory(
      'thrain',
      { backstory: 'Cleric from the north.', background: 'Acolyte' },
      'h3',
    );
    answer = 'LINE: Wears a heavy cloak';
    await read();
    expect(prompts).toEqual([]);
    expect(await texts()).toEqual([]);
    expect(await portraits.getStory('thrain')).toMatchObject({
      thin: true,
      hooks: [],
      readHash: 'h3',
    });
  });

  it('drops a line that retells the backstory', async () => {
    await portraits.putStory(
      'thrain',
      {
        backstory:
          'Thrain forged a marriage certificate for a friend, fled the city that same night and has slept in barns ever since, telling nobody why at all, not even the innkeeper.',
      },
      'h4',
    );
    answer = 'LINE: Boasts about forging a certificate of marriage\nLINE: Sleeps lightly';
    await read();
    expect(await texts()).toEqual(['Sleeps lightly']);
  });

  it('asks no model about a blank sheet', async () => {
    await portraits.putStory('thrain', { backstory: '' }, 'h2');
    await read();
    expect(prompts).toEqual([]);
    expect(await portraits.getStory('thrain')).toMatchObject({ thin: true, readHash: 'h2' });
  });
});

describe('looking at play', () => {
  async function session(id: string) {
    await records.putRecording({
      id,
      campaignId: 'camp',
      startedAt: 0,
      stoppedAt: 10,
      status: 'processed',
    });
    await records.putTrack({
      id: `t-${id}`,
      recordingId: id,
      speakerId: 'bob',
      speakerName: 'Thrain',
      filePath: '/a',
      startOffsetMs: 0,
      private: false,
      transcribedAt: null,
    });
    await records.saveTrackTranscript(`t-${id}`, [{ startMs: 0, endMs: 1, text: 'I wait' }], 1);
    await records.putSummary({
      recordingId: id,
      kind: 'notes',
      subject: '',
      visibility: 'dm',
      text: '## Events\n- Thrain fed the stray dog',
      modelCalls: 1,
      createdAt: 1,
    });
    await records.putSummary({
      recordingId: id,
      kind: 'session',
      subject: '',
      visibility: 'members',
      text: 'THE TALE SAYS HE FLEW',
      modelCalls: 1,
      createdAt: 1,
    });
  }

  it('is given the notes and never a tale, and only for those who spoke', async () => {
    await session('s1');
    answer = 'LINE: Feeds strays';
    await play('s1');
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('fed the stray dog');
    expect(prompts[0]).not.toContain('THE TALE');
    expect(await texts()).toEqual(['Feeds strays']);
    expect(await texts('other')).toEqual([]);
  });

  it('shows a trait once a second session does, and a reprocess does not count twice', async () => {
    await session('s1');
    answer = 'LINE: Feeds strays';
    await play('s1');
    await play('s1');
    expect((await portraits.lines('thrain'))[0]).toMatchObject({ sightings: 1 });
    await session('s2');
    answer = 'SEEN: 1';
    await play('s2');
    expect(prompts.at(-1)).toContain('1. Feeds strays');
    expect((await portraits.lines('thrain'))[0]).toMatchObject({ sightings: 2 });
  });

  it('does nothing for a character the DM has set aside', async () => {
    await session('s1');
    records.players.set('camp', []);
    await play('s1');
    expect(prompts).toEqual([]);
  });
});

describe('the thin-backstory nudge', () => {
  const played = [{ id: 'thrain' }, { id: 'other' }] as PortraitCharacter[];
  const thin = async (id: string) => {
    await portraits.putStory(id, { backstory: '' }, 'h');
    await portraits.markRead(id, 'h', [], true);
  };
  const nudged = async (recordingId: string) =>
    (
      await Promise.all(
        ['thrain', 'other'].map(async (id) =>
          (await portraits.getStory(id))?.nudgedRecordingId === recordingId ? id : null,
        ),
      )
    ).filter(Boolean);

  it('names one a session, and not the same one for four sessions', async () => {
    await thin('thrain');
    await thin('other');
    const earlier: string[] = [];
    const names: string[][] = [];
    for (let i = 1; i <= 6; i += 1) {
      await nudgeThin(portraits, played, `r${i}`, earlier, i);
      await nudgeThin(portraits, played, `r${i}`, earlier, i + 100); // a retry names nobody else
      names.push((await nudged(`r${i}`)) as string[]);
      earlier.unshift(`r${i}`);
    }
    expect(names).toEqual([['other'], ['thrain'], [], [], [], ['other']]);
  });
});
