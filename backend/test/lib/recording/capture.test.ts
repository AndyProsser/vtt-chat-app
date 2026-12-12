import { MemoryJobQueue, MemoryRecordsStore, PROCESS_RECORDING_JOB } from '@vtt-chat-app/ai';
import { beforeEach, describe, expect, it } from 'vitest';

import { MemoryAckStore } from '../../../src/lib/recording/ackStore.js';
import { MemoryConsentStore } from '../../../src/lib/recording/consentStore.js';
import {
  RecordingCapture,
  type CaptureDeps,
  type EgressResult,
  type OrphanEgress,
  type RestoredRecording,
  type RecorderTrack,
  type TrackRecorder,
} from '../../../src/lib/recording/capture.js';
import { orphanOfPath } from '../../../src/lib/recording/liveKitRecorder.js';

const CAMPAIGN = 'camp-1';
const REC = 'rec-1';

/** A LiveKit stand-in: you decide who is publishing; starting an egress "writes" a file. */
class FakeRecorder implements TrackRecorder {
  tracks: RecorderTrack[] = [];
  started: { egressId: string; trackSid: string; filepath: string; at: number }[] = [];
  results = new Map<string, EgressResult>();
  failListing = false;
  failEgress = new Set<string>();
  /** Egresses LiveKit cannot answer about (an API error). */
  failResult = new Set<string>();
  stops: string[] = [];
  n = 0;
  constructor(private readonly clock: () => number) {}

  async listAudioTracks(): Promise<RecorderTrack[]> {
    if (this.failListing) throw new Error('livekit unreachable');
    return [...this.tracks];
  }
  async start(_room: string, trackSid: string, filepath: string): Promise<string> {
    const egressId = `eg-${++this.n}`;
    this.started.push({ egressId, trackSid, filepath, at: this.clock() });
    this.results.set(egressId, { state: 'active' });
    return egressId;
  }
  async stop(egressId: string): Promise<void> {
    this.stops.push(egressId);
    this.finish(egressId);
  }
  /** The speaker left: the egress ends by itself. */
  finish(egressId: string): void {
    const s = this.started.find((x) => x.egressId === egressId);
    if (!s) return;
    this.results.set(
      egressId,
      this.failEgress.has(s.trackSid)
        ? { state: 'failed', error: 'disk full' }
        : {
            state: 'complete',
            file: s.filepath.replace('{time}', `t${egressId}`) + '.ogg',
            startedAtMs: s.at,
          },
    );
  }
  async result(egressId: string): Promise<EgressResult> {
    if (this.failResult.has(egressId)) throw new Error('livekit api error');
    return this.results.get(egressId) ?? { state: 'failed', error: 'unknown egress' };
  }
  /** What LiveKit still knows after a backend restart: every egress it was asked to start. */
  async orphans(): Promise<OrphanEgress[]> {
    if (this.failListing) throw new Error('livekit unreachable');
    return this.started.flatMap((s) => {
      const o = orphanOfPath(s.egressId, s.filepath);
      return o ? [{ ...o, trackSid: s.trackSid }] : [];
    });
  }
}

let time: number;
let recorder: FakeRecorder;
let records: MemoryRecordsStore;
let jobs: MemoryJobQueue;
let acks: MemoryAckStore;
let capture: RecordingCapture;
let log: string[];

let recStartedAt = 0;
const change = (event: 'STARTED' | 'PAUSED' | 'RESUMED' | 'STOPPED') => {
  if (event === 'STARTED') recStartedAt = time;
  return { campaignId: CAMPAIGN, recordingId: REC, event, startedAt: recStartedAt, at: time };
};
/** What the server does on a change: save it (awaited), then let capture follow it. */
async function record(c: RecordingCapture, ch: ReturnType<typeof change>): Promise<void> {
  await c.persist(ch);
  c.onRecordingChange(ch);
}
const publish = (identity: string) =>
  recorder.tracks.push({ identity, trackSid: `sid-${identity}-${recorder.tracks.length}` });

beforeEach(() => {
  time = 1_000_000;
  recorder = new FakeRecorder(() => time);
  records = new MemoryRecordsStore();
  jobs = new MemoryJobQueue();
  acks = new MemoryAckStore({ now: () => time });
  log = [];
  capture = makeCapture();
});

function makeCapture(extra: Partial<CaptureDeps> = {}): RecordingCapture {
  return new RecordingCapture({
    recorder,
    records,
    jobs,
    acks,
    dir: '/out/',
    speakerName: async (_c, id) => `name-of-${id}`,
    describeSound: async (id) =>
      ({
        door: { name: 'Door creak', category: 'effect' },
        wind: { name: 'Wind', category: 'ambience' },
      })[id],
    describeScene: async () => ['Dripping', 'Hum', 'Dripping'],
    now: () => time,
    newId: (() => {
      let i = 0;
      return () => `track-${++i}`;
    })(),
    log: (l) => log.push(l),
    sleep: async () => {
      time += 100;
    },
    pollMs: 100,
    ...extra,
  });
}

async function ack(user: string): Promise<void> {
  await acks.ack(CAMPAIGN, REC, user);
  capture.onAck(CAMPAIGN);
  await capture.idle();
}

describe('RecordingCapture', () => {
  it('writes a durable recording row and a "started" bookmark', async () => {
    await record(capture, change('STARTED'));
    await capture.idle();
    expect(await records.getRecording(REC)).toMatchObject({
      campaignId: CAMPAIGN,
      status: 'recording',
      startedAt: 1_000_000,
    });
    expect((await records.listRecordingEvents(REC)).map((e) => e.event)).toEqual(['started']);
  });

  it("notes scene changes with their name and ambience in the recording's timeline, with the offset of when they happened", async () => {
    await record(capture, change('STARTED'));
    await capture.idle();
    time += 2_000;
    capture.onTableEvent(CAMPAIGN, 'scene.started', {
      sceneId: 'sc1',
      name: 'Crypt\u0007 \n of Bones',
    });
    time += 1_000;
    capture.onTableEvent(CAMPAIGN, 'scene.stopped', { sceneId: 'sc1' });
    capture.onTableEvent(CAMPAIGN, 'chat.message', { text: 'not a sound' });
    await capture.idle();
    const events = await records.listRecordingEvents(REC);
    expect(events.map((e) => e.event)).toEqual(['started', 'scene', 'scene']);
    expect(events[1]).toMatchObject({
      at: 1_002_000,
      detail: {
        action: 'start',
        sceneId: 'sc1',
        name: 'Crypt of Bones',
        ambience: ['Dripping', 'Hum'],
      },
    });
    expect(events[2]).toMatchObject({ at: 1_003_000, detail: { action: 'stop' } });
  });

  it('notes individual effects and loops only when RECORD_SOUNDBOARD is on, by name and category', async () => {
    const play = (id: string, mode: string, extra = {}) =>
      capture.onTableEvent(CAMPAIGN, 'sound.play', {
        playId: `p-${id}`,
        soundId: id,
        mode,
        ...extra,
      });
    // Off (the default): nothing about individual sounds, scenes still noted.
    await record(capture, change('STARTED'));
    await capture.idle();
    play('door', 'oneshot');
    capture.onTableEvent(CAMPAIGN, 'sound.stop', { playId: null });
    capture.onTableEvent(CAMPAIGN, 'scene.started', { sceneId: 'sc1', name: 'Crypt' });
    await capture.idle();
    expect((await records.listRecordingEvents(REC)).map((e) => e.event)).toEqual([
      'started',
      'scene',
    ]);

    // On: effects and loops are named, a loop's stop carries the loop's name.
    capture = makeCapture({ cues: new Set(['scene', 'sounds']) });
    capture.onRecordingChange({ ...change('STARTED'), recordingId: 'rec-2' });
    await capture.idle();
    play('door', 'oneshot');
    play('wind', 'loop');
    capture.onTableEvent(CAMPAIGN, 'sound.stop', { playId: 'p-wind' });
    await capture.idle();
    const events = (await records.listRecordingEvents('rec-2')).filter((e) => e.event === 'sound');
    expect(events.map((e) => e.detail)).toEqual([
      { action: 'play', name: 'Door creak', category: 'effect', mode: 'oneshot' },
      { action: 'play', name: 'Wind', category: 'ambience', mode: 'loop' },
      { action: 'stop', name: 'Wind' },
    ]);
  });

  it('never notes a sound played to chosen people only', async () => {
    capture = makeCapture({ cues: new Set(['scene', 'sounds']) });
    await record(capture, change('STARTED'));
    await capture.idle();
    capture.onTableEvent(
      CAMPAIGN,
      'sound.play',
      { playId: 'p', soundId: 'door', mode: 'oneshot' },
      new Set(['alice']),
    );
    await capture.idle();
    expect((await records.listRecordingEvents(REC)).map((e) => e.event)).toEqual(['started']);
  });

  it("notes the DM's character voice once per change, by name, and party splits and merges by member names (when the operator turned them on)", async () => {
    capture = makeCapture({ cues: new Set(['scene', 'voice', 'groups']) });
    await record(capture, change('STARTED'));
    await capture.idle();
    time += 5_000;
    capture.onVoiceEffect(CAMPAIGN, 'dm', 'Dragon');
    capture.onVoiceEffect(CAMPAIGN, 'dm', 'dragon'); // same voice again: not noted twice
    const split = {
      parties: [
        { id: 'g1', name: 'Cave' },
        { id: 'g2', name: 'Tower\u0000' },
        { id: 'g3', name: 'Empty' },
      ],
      assignments: { bob: 'g1', alice: 'g1', carol: 'g2' },
    };
    capture.onPartyState(CAMPAIGN, { parties: [], assignments: {} }); // nothing yet: not a merge
    capture.onPartyState(CAMPAIGN, split);
    capture.onPartyState(CAMPAIGN, split); // unchanged
    capture.onPartyState(CAMPAIGN, { parties: split.parties, assignments: {} }); // everyone back
    await capture.idle();
    const events = (await records.listRecordingEvents(REC)).filter((e) =>
      ['voice', 'group'].includes(e.event),
    );
    expect(events.map((e) => [e.event, e.at, e.detail])).toEqual([
      ['voice', 1_005_000, { voice: 'dragon', by: 'name-of-dm' }],
      [
        'group',
        1_005_000,
        {
          groups: [
            { name: 'Cave', members: ['name-of-alice', 'name-of-bob'] },
            { name: 'Tower', members: ['name-of-carol'] },
          ],
        },
      ],
      ['group', 1_005_000, { groups: [] }],
    ]);
  });

  it('never records a private aside: the DM\u2019s and the player\u2019s files stop and are not restarted until it ends', async () => {
    await record(capture, change('STARTED'));
    await capture.idle();
    for (const who of ['dm', 'ann', 'bo']) publish(who);
    for (const who of ['dm', 'ann', 'bo']) await ack(who);
    expect(recorder.started).toHaveLength(3);
    time += 10_000;
    const split = { parties: [], assignments: {}, aside: { dmId: 'dm', playerId: 'ann' } };
    capture.onPartyState(CAMPAIGN, split);
    await capture.idle();
    // their audio so far is kept; only bo is still being written
    expect((await records.listTracks(REC)).map((t) => t.speakerId).sort()).toEqual(['ann', 'dm']);
    // reconciling (a late ack, the timer) must not bring them back
    await ack('bo');
    capture.onAck(CAMPAIGN);
    await capture.idle();
    expect(recorder.started).toHaveLength(3);
    // the timeline says that it happened and who with, never what was said
    const aside = (await records.listRecordingEvents(REC)).filter((e) => e.event === 'aside');
    expect(aside.map((e) => e.detail)).toEqual([{ phase: 'start', player: 'name-of-ann' }]);
    time += 30_000;
    capture.onPartyState(CAMPAIGN, { parties: [], assignments: {}, aside: null });
    await capture.idle();
    expect(recorder.started).toHaveLength(5); // dm and ann are captured again, in new files
    expect(
      (await records.listRecordingEvents(REC))
        .filter((e) => e.event === 'aside')
        .map((e) => e.detail),
    ).toEqual([{ phase: 'start', player: 'name-of-ann' }, { phase: 'end' }]);
  });

  it('does not capture two people who are already in an aside when the recording starts', async () => {
    capture.onPartyState(CAMPAIGN, {
      parties: [],
      assignments: {},
      aside: { dmId: 'dm', playerId: 'ann' },
    });
    await record(capture, change('STARTED'));
    await capture.idle();
    for (const who of ['dm', 'ann', 'bo']) publish(who);
    for (const who of ['dm', 'ann', 'bo']) await ack(who);
    expect(recorder.started.map((s) => s.filepath.split('/').pop()?.split('@')[0])).toEqual(['bo']);
  });

  it('notes only scene changes unless the operator chose more cues', async () => {
    capture = makeCapture();
    await record(capture, change('STARTED'));
    await capture.idle();
    capture.onTableEvent(CAMPAIGN, 'scene.started', { sceneId: 's1', name: 'The Crypt' });
    capture.onTableEvent(CAMPAIGN, 'sound.play', { soundId: 'door' });
    capture.onVoiceEffect(CAMPAIGN, 'dm', 'dragon');
    capture.onPartyState(CAMPAIGN, { parties: [{ id: 'g', name: 'G' }], assignments: { a: 'g' } });
    await capture.idle();
    expect((await records.listRecordingEvents(REC)).map((e) => e.event)).toEqual([
      'started',
      'scene',
    ]);
    capture = makeCapture({ cues: new Set() });
    await record(capture, change('STARTED'));
    await capture.idle();
    capture.onTableEvent(CAMPAIGN, 'scene.started', { sceneId: 's2', name: 'Silent' });
    await capture.idle();
    expect(
      (await records.listRecordingEvents(REC)).filter((e) => e.event === 'scene'),
    ).toHaveLength(1);
  });

  it('does not log scenes, voices or groups while nothing is recording or while the recording is paused', async () => {
    capture = makeCapture({ cues: new Set(['scene', 'voice', 'groups', 'sounds']) });
    capture.onTableEvent(CAMPAIGN, 'scene.started', { sceneId: 's0', name: 'Before' });
    await record(capture, change('STARTED'));
    await record(capture, change('PAUSED'));
    await capture.idle();
    capture.onTableEvent(CAMPAIGN, 'scene.started', { sceneId: 's1', name: 'Paused' });
    capture.onVoiceEffect(CAMPAIGN, 'dm', 'giant');
    capture.onPartyState(CAMPAIGN, { parties: [{ id: 'g', name: 'G' }], assignments: { a: 'g' } });
    await capture.idle();
    expect((await records.listRecordingEvents(REC)).map((e) => e.event)).toEqual([
      'started',
      'paused',
    ]);
  });

  it('does not record a player until they have acknowledged the start cue', async () => {
    publish('alice');
    await record(capture, change('STARTED'));
    await capture.idle();
    expect(recorder.started).toHaveLength(0);
    await ack('alice');
    expect(recorder.started).toHaveLength(1);
    expect(recorder.started[0]?.filepath).toBe(`/out/${REC}/alice@{time}`);
  });

  it('records only the acknowledged speakers when several are publishing', async () => {
    publish('alice');
    publish('bob');
    await record(capture, change('STARTED'));
    await capture.idle();
    await ack('alice');
    expect(recorder.started).toHaveLength(1);
    await ack('bob');
    expect(recorder.started).toHaveLength(2);
  });

  it('captures a late joiner only after they ack, and never twice', async () => {
    await record(capture, change('STARTED'));
    await capture.idle();
    publish('late');
    capture.onAck(CAMPAIGN); // a timer tick: published but not acknowledged
    await capture.idle();
    expect(recorder.started).toHaveLength(0);
    await ack('late');
    capture.onAck(CAMPAIGN);
    await capture.idle();
    expect(recorder.started).toHaveLength(1);
  });

  it('turns every file into a track on stop, with names and offsets, and queues one job', async () => {
    publish('alice');
    await record(capture, change('STARTED'));
    await capture.idle();
    await ack('alice'); // egress starts at t=1_000_000
    time += 5_000;
    publish('bob');
    await ack('bob'); // egress starts at t=1_005_000
    time += 60_000;
    await record(capture, change('STOPPED'));
    await capture.idle();

    const tracks = await records.listTracks(REC);
    expect(tracks.map((t) => [t.speakerId, t.speakerName, t.startOffsetMs, t.private])).toEqual([
      ['alice', 'name-of-alice', 0, false],
      ['bob', 'name-of-bob', 5_000, false],
    ]);
    expect(tracks[0]?.filePath).toMatch(new RegExp(`^/out/${REC}/alice@t`));
    expect(await records.getRecording(REC)).toMatchObject({ status: 'stopped', stoppedAt: time });
    expect((await records.listRecordingEvents(REC)).map((e) => e.event)).toEqual([
      'started',
      'stopped',
    ]);
    const queued = await jobs.list(['queued']);
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ kind: PROCESS_RECORDING_JOB, recordingId: REC });
  });

  it('keeps a sound-effects track as a private file that is never transcribed', async () => {
    publish('dm');
    recorder.tracks.push({ identity: 'dm', trackSid: 'sid-effects', effects: true });
    await record(capture, change('STARTED'));
    await capture.idle();
    await ack('dm');
    await record(capture, change('STOPPED'));
    await capture.idle();
    const tracks = await records.listTracks(REC);
    const effects = tracks.find((t) => t.speakerName === 'Sound effects');
    expect(effects).toMatchObject({ speakerId: 'dm', private: true });
    expect(effects?.filePath).toMatch(new RegExp(`^/out/${REC}/dm-effects@t`));
    expect(tracks.find((t) => t.speakerName === 'name-of-dm')?.private).toBe(false);
  });

  it('keeps public chat typed from start to stop, pauses included, and nothing outside it', async () => {
    const line = (text: string) => ({
      senderId: 'alice',
      senderName: 'Aria',
      text,
      at: time,
    });
    capture.onChat(CAMPAIGN, line('before')); // nothing is recording yet
    await capture.idle();
    await record(capture, change('STARTED'));
    await capture.idle();
    time += 1000;
    capture.onChat(CAMPAIGN, line('during'));
    await record(capture, change('PAUSED'));
    await capture.idle();
    time += 1000;
    capture.onChat(CAMPAIGN, line('while paused'));
    await record(capture, change('STOPPED'));
    await capture.idle();
    capture.onChat(CAMPAIGN, line('after'));
    await capture.idle();
    const typed = (await records.listRecordingEvents(REC)).filter((e) => e.event === 'chat');
    expect(typed.map((e) => e.detail?.text)).toEqual(['during', 'while paused']);
    expect(typed[0]?.detail).toEqual({ senderId: 'alice', senderName: 'Aria', text: 'during' });
  });

  it('notes loot moving on the table while a recording is open, pauses included, with who got what', async () => {
    const item = (over: Record<string, unknown> = {}) => ({
      id: 'i1',
      campaignId: CAMPAIGN,
      name: 'Black pearl',
      description: 'A gem',
      quantity: 3,
      kind: 'item' as const,
      itemType: 'gem',
      rarity: null,
      claimedBy: null,
      claimedFor: null,
      split: null,
      ...over,
    });
    capture.onLoot(CAMPAIGN, 'dropped', item()); // nothing is recording yet
    await capture.idle();
    await record(capture, change('STARTED'));
    await capture.idle();
    capture.onLoot(CAMPAIGN, 'dropped', item());
    capture.onLoot(CAMPAIGN, 'claimed', item({ claimedBy: 'alice', claimedFor: 'assigned' }));
    capture.onLoot(CAMPAIGN, 'claimed', item({ claimedBy: 'bob', claimedFor: 'party' }));
    capture.onLoot(CAMPAIGN, 'claimed', item({ claimedBy: 'bob', claimedFor: 'self' }));
    capture.onLoot(CAMPAIGN, 'claimed', item({ claimedBy: null, claimedFor: null }));
    await record(capture, change('PAUSED'));
    await capture.idle();
    capture.onLoot(
      CAMPAIGN,
      'claimed',
      item({
        name: 'gp',
        kind: 'coin',
        itemType: 'coin',
        quantity: 100,
        claimedBy: 'dm',
        claimedFor: 'split',
        split: {
          shares: [
            { userId: 'alice', amount: 50 },
            { userId: 'bob', amount: 50 },
          ],
          remainder: 0,
        },
      }),
    );
    capture.onLoot(CAMPAIGN, 'removed', item());
    await record(capture, change('STOPPED'));
    await capture.idle();
    capture.onLoot(CAMPAIGN, 'dropped', item()); // after the stop
    await capture.idle();
    const loot = (await records.listRecordingEvents(REC)).filter((e) => e.event === 'loot');
    expect(loot.map((e) => e.detail?.action)).toEqual([
      'dropped',
      'given',
      'stored',
      'taken',
      'returned',
      'split',
      'removed',
    ]);
    const base = { name: 'Black pearl', quantity: 3, kind: 'item', itemType: 'gem', rarity: null };
    expect(loot[1]?.detail).toEqual({ action: 'given', ...base, to: 'name-of-alice' });
    expect(loot[2]?.detail).toEqual({ action: 'stored', ...base, by: 'name-of-bob' });
    expect(loot[5]?.detail).toMatchObject({
      action: 'split',
      name: 'gp',
      quantity: 100,
      kind: 'coin',
      shares: [
        { name: 'name-of-alice', amount: 50 },
        { name: 'name-of-bob', amount: 50 },
      ],
      remainder: 0,
    });
  });

  it('never puts an out-of-character line in the timeline, the transcript or search', async () => {
    const line = (text: string, kind?: 'chat' | 'say' | 'do' | 'ooc') => ({
      senderId: 'alice',
      senderName: 'Aria',
      text,
      at: time,
      ...(kind ? { kind } : {}),
    });
    await record(capture, change('STARTED'));
    await capture.idle();
    capture.onChat(CAMPAIGN, line('Aria is running late zebra', 'ooc'));
    capture.onChat(CAMPAIGN, line('plain zebra'));
    capture.onChat(CAMPAIGN, line('spoken zebra', 'say'));
    capture.onChat(CAMPAIGN, line('acts zebra', 'do'));
    await capture.idle();
    const typed = (await records.listRecordingEvents(REC)).filter((e) => e.event === 'chat');
    expect(typed.map((e) => e.detail?.text)).toEqual(['plain zebra', 'spoken zebra', 'acts zebra']);
    // The kind is kept on the line, so the worker can check it again.
    expect(typed.map((e) => e.detail?.kind)).toEqual([undefined, 'say', 'do']);
    const hits = await records.search(CAMPAIGN, 'zebra', {
      includeDmOnly: true,
      includeTranscript: true,
      limit: 20,
    });
    expect(hits.map((h) => h.snippet).join(' ')).not.toContain('late');
    expect(hits).toHaveLength(3);
  });

  it('pause ends the files and resume starts new ones: a speaker gets one track per stretch', async () => {
    publish('alice');
    await record(capture, change('STARTED'));
    await capture.idle();
    await ack('alice');
    time += 10_000;
    await record(capture, change('PAUSED'));
    await capture.idle();
    expect(await records.listTracks(REC)).toHaveLength(1);

    time += 30_000; // paused: nothing is captured
    capture.onAck(CAMPAIGN);
    await capture.idle();
    expect(recorder.started).toHaveLength(1);

    await record(capture, change('RESUMED'));
    await capture.idle();
    expect(recorder.started).toHaveLength(2);
    time += 10_000;
    await record(capture, change('STOPPED'));
    await capture.idle();

    const tracks = await records.listTracks(REC);
    expect(tracks.map((t) => t.startOffsetMs)).toEqual([0, 40_000]);
    expect((await records.listRecordingEvents(REC)).map((e) => e.event)).toEqual([
      'started',
      'paused',
      'resumed',
      'stopped',
    ]);
  });

  describe('past the start cue\u2019s 30-minute replay window (a long session)', () => {
    const LATER = 31 * 60_000;

    it('keeps recording everyone after a pause and resume, without asking them to hear the cue again', async () => {
      publish('ann');
      publish('bo');
      await record(capture, change('STARTED'));
      await capture.idle();
      await ack('ann');
      await ack('bo');
      time += LATER;
      await record(capture, change('PAUSED'));
      await capture.idle();
      time += 10 * 60_000;
      await record(capture, change('RESUMED'));
      await capture.idle();
      expect(recorder.started).toHaveLength(4);
    });

    it('keeps recording the DM and the player once a private aside ends', async () => {
      await record(capture, change('STARTED'));
      await capture.idle();
      for (const who of ['dm', 'ann']) publish(who);
      for (const who of ['dm', 'ann']) await ack(who);
      time += LATER;
      capture.onPartyState(CAMPAIGN, {
        parties: [],
        assignments: {},
        aside: { dmId: 'dm', playerId: 'ann' },
      });
      await capture.idle();
      time += 60_000;
      capture.onPartyState(CAMPAIGN, { parties: [], assignments: {}, aside: null });
      await capture.idle();
      expect(recorder.started).toHaveLength(4);
    });

    it('records a player whose voice reconnected (a new track) without a new acknowledgement', async () => {
      publish('ann');
      await record(capture, change('STARTED'));
      await capture.idle();
      await ack('ann');
      time += LATER;
      // ann's voice drops and comes back: the old file ends, a new track is published
      recorder.tracks = [];
      recorder.finish('eg-1');
      publish('ann');
      capture.onAck(CAMPAIGN);
      await capture.idle();
      expect(recorder.started).toHaveLength(2);
    });

    it('still never records someone who has not heard this recording\u2019s start cue', async () => {
      publish('ann');
      await record(capture, change('STARTED'));
      await capture.idle();
      await acks.ack(CAMPAIGN, 'an-earlier-recording', 'ann');
      time += LATER;
      await record(capture, change('PAUSED'));
      await record(capture, change('RESUMED'));
      await capture.idle();
      expect(recorder.started).toHaveLength(0);
    });
  });

  describe('stopping, failure-safe', () => {
    async function twoSpeakers() {
      publish('ann');
      publish('bo');
      await record(capture, change('STARTED'));
      await capture.idle();
      await ack('ann');
      await ack('bo');
    }

    it('asks every file to stop at once, before waiting for any', async () => {
      await twoSpeakers();
      const stopsWhenFirstAsked: number[] = [];
      const result = recorder.result.bind(recorder);
      recorder.result = async (id) => {
        stopsWhenFirstAsked.push(recorder.stops.length);
        return result(id);
      };
      await record(capture, change('STOPPED'));
      await capture.idle();
      expect(stopsWhenFirstAsked[0]).toBe(2);
    });

    it('keeps the stop going until LiveKit answers: nothing left recording, and processing is always queued', async () => {
      await twoSpeakers();
      recorder.failResult.add('eg-2');
      await record(capture, change('STOPPED'));
      await capture.idle();
      // both were asked to stop; ann's file is kept; bo's is not known yet, so the recording is not closed
      expect(recorder.stops.sort()).toEqual(['eg-1', 'eg-2']);
      expect((await records.listTracks(REC)).map((t) => t.speakerId)).toEqual(['ann']);
      expect((await records.getRecording(REC))?.status).toBe('recording');
      expect(await jobs.list()).toHaveLength(0);
      expect(log.join('\n')).toContain('the stop is retried');
      recorder.failResult.clear();
      capture.tick();
      await capture.idle();
      expect((await records.listTracks(REC)).map((t) => t.speakerId).sort()).toEqual(['ann', 'bo']);
      expect((await records.getRecording(REC))?.status).toBe('stopped');
      expect(await jobs.list(['queued'])).toHaveLength(1);
    });

    it('stops a file LiveKit started but the backend never heard back about (a start that timed out)', async () => {
      await twoSpeakers();
      // LiveKit started a file for ann, but the answer never arrived: the backend does not know it.
      recorder.started.push({
        egressId: 'eg-lost',
        trackSid: 'sid-ann-0',
        filepath: `/out/${REC}/ann@{time}`,
        at: time,
      });
      recorder.results.set('eg-lost', { state: 'active' });
      await record(capture, change('STOPPED'));
      await capture.idle();
      expect(recorder.stops).toContain('eg-lost');
      expect((await records.listTracks(REC)).map((t) => t.speakerId).sort()).toEqual([
        'ann',
        'ann',
        'bo',
      ]);
      expect((await records.getRecording(REC))?.status).toBe('stopped');
    });

    it('gives up on a file that never finishes, so processing still goes ahead', async () => {
      capture = makeCapture({ giveUpMs: 60_000, finalizeTimeoutMs: 1_000 });
      await twoSpeakers();
      recorder.stop = async (id) => {
        recorder.stops.push(id);
        if (id !== 'eg-2') recorder.finish(id); // bo's file sticks in "ending" for good
      };
      await record(capture, change('STOPPED'));
      await capture.idle();
      expect((await records.getRecording(REC))?.status).toBe('recording');
      time += 61_000;
      capture.tick();
      await capture.idle();
      expect((await records.listTracks(REC)).map((t) => t.speakerId)).toEqual(['ann']);
      expect((await records.getRecording(REC))?.status).toBe('stopped');
      expect(await jobs.list(['queued'])).toHaveLength(1);
      expect(log.join('\n')).toContain('gave up on 1 file(s) (bo)');
    });

    it('a stop waiting for its files does not hold up the table\u2019s next recording', async () => {
      capture = makeCapture({ sleep: () => new Promise<void>(() => undefined) }); // the wait never ends
      await twoSpeakers();
      recorder.stop = async (id) => void recorder.stops.push(id); // files take their time to finish
      await record(capture, change('STOPPED'));
      const next = {
        campaignId: CAMPAIGN,
        recordingId: 'rec-2',
        event: 'STARTED' as const,
        startedAt: time,
        at: time,
      };
      await capture.persist(next);
      capture.onRecordingChange(next);
      await acks.ack(CAMPAIGN, 'rec-2', 'ann');
      capture.onAck(CAMPAIGN);
      // The table's queue runs; the stop's wait never ends in this test.
      await new Promise((r) => setTimeout(r, 10));
      expect(recorder.started.some((s) => s.filepath.includes('/rec-2/ann'))).toBe(true);
    });
  });

  describe('timer ticks', () => {
    it('never piles up checks behind a slow LiveKit', async () => {
      publish('ann');
      await record(capture, change('STARTED'));
      await capture.idle();
      let release!: () => void;
      const slow = new Promise<void>((r) => (release = r));
      let calls = 0;
      const list = recorder.listAudioTracks.bind(recorder);
      recorder.listAudioTracks = async (room) => {
        calls += 1;
        await slow;
        return list(room);
      };
      for (let i = 0; i < 50; i++) capture.tick();
      release();
      await capture.idle();
      expect(calls).toBe(1);
      capture.tick();
      await capture.idle();
      expect(calls).toBe(2);
    });

    it('one refused start does not skip the others, and the table is told if it goes on', async () => {
      const told: string[] = [];
      capture = makeCapture({ onNotCaptured: (_c, _r, id) => told.push(id) });
      publish('ann');
      publish('bo');
      await record(capture, change('STARTED'));
      await capture.idle();
      const start = recorder.start.bind(recorder);
      recorder.start = async (room, sid, path) => {
        if (sid.startsWith('sid-ann')) throw new Error('not enough cpu');
        return start(room, sid, path);
      };
      await ack('ann');
      await ack('bo');
      expect(recorder.started.map((s) => s.trackSid)).toEqual(['sid-bo-1']);
      expect(told).toEqual([]);
      time += 61_000;
      capture.tick();
      await capture.idle();
      capture.tick();
      await capture.idle();
      expect(told).toEqual(['ann']);
    });
  });

  it('registers a file that ended by itself when the speaker left', async () => {
    publish('alice');
    await record(capture, change('STARTED'));
    await capture.idle();
    await ack('alice');
    recorder.tracks = []; // alice leaves; Egress finishes the file on its own
    recorder.finish('eg-1');
    capture.onAck(CAMPAIGN);
    await capture.idle();
    expect(await records.listTracks(REC)).toHaveLength(1);
  });

  it('survives a failed egress: no track for it, the recording still stops and is processed', async () => {
    publish('alice');
    recorder.failEgress.add('sid-alice-0');
    await record(capture, change('STARTED'));
    await capture.idle();
    await ack('alice');
    await record(capture, change('STOPPED'));
    await capture.idle();
    expect(await records.listTracks(REC)).toHaveLength(0);
    expect(log.join('\n')).toContain('failed: disk full');
    expect((await records.getRecording(REC))?.status).toBe('stopped');
    expect(await jobs.list(['queued'])).toHaveLength(1);
  });

  it('survives LiveKit being unreachable, and recovers on the next check', async () => {
    publish('alice');
    recorder.failListing = true;
    await record(capture, change('STARTED'));
    await capture.idle();
    expect(log.join('\n')).toContain('livekit unreachable');
    expect(await records.getRecording(REC)).toBeDefined(); // the recording itself is intact
    recorder.failListing = false;
    await ack('alice');
    expect(recorder.started).toHaveLength(1);
  });

  it('queues the job even when nothing was captured', async () => {
    await record(capture, change('STARTED'));
    await capture.idle();
    await record(capture, change('STOPPED'));
    await capture.idle();
    expect(await jobs.list(['queued'])).toHaveLength(1);
  });

  it('ignores events for a campaign it is not recording', async () => {
    await record(capture, change('PAUSED'));
    await record(capture, change('STOPPED'));
    capture.onAck('other');
    await capture.idle();
    expect(await jobs.list()).toHaveLength(0);
  });

  it('marks a recording that a restart cut off, instead of leaving it "recording" forever', async () => {
    await records.putRecording({
      id: 'orphan',
      campaignId: 'camp-x',
      startedAt: 1,
      stoppedAt: null,
      status: 'recording',
    });
    expect(await capture.recoverInterrupted()).toBe(1);
    expect((await records.getRecording('orphan'))?.status).toBe('failed');
    expect((await records.listRecordingEvents('orphan')).map((e) => e.event)).toEqual([
      'interrupted',
    ]);
  });

  describe('after a restart', () => {
    /** A new process: same database and same LiveKit, but no memory of the recording. */
    const restarted = (extra: Partial<CaptureDeps> = {}) =>
      new RecordingCapture({
        recorder,
        records,
        jobs,
        acks,
        dir: '/out/',
        speakerName: async (_c, id) => `name-of-${id}`,
        now: () => time,
        newId: (() => {
          let i = 100;
          return () => `track-${++i}`;
        })(),
        log: (l) => log.push(l),
        sleep: async () => {
          time += 100;
        },
        pollMs: 100,
        ...extra,
      });

    async function recordingWithTwoSpeakers() {
      await record(capture, change('STARTED'));
      await capture.idle();
      publish('ann');
      publish('bo');
      await ack('ann');
      await ack('bo');
      expect(recorder.started).toHaveLength(2);
    }

    it('stops the egresses that kept running, keeps their audio as tracks and queues processing', async () => {
      await recordingWithTwoSpeakers();
      time += 60_000;

      const fresh = restarted();
      expect(await fresh.recoverInterrupted()).toBe(1);

      // Nothing is left recording invisibly: every egress was stopped.
      expect([...recorder.results.values()].map((r) => r.state)).toEqual(['complete', 'complete']);
      const tracks = await records.listTracks(REC);
      expect(tracks.map((t) => t.speakerId).sort()).toEqual(['ann', 'bo']);
      expect(tracks.every((t) => t.filePath.endsWith('.ogg'))).toBe(true);

      const recording = await records.getRecording(REC);
      expect(recording?.status).toBe('stopped');
      expect(recording?.stoppedAt).toBe(time);
      expect((await records.listRecordingEvents(REC)).map((e) => e.event)).toEqual([
        'started',
        'interrupted',
        'stopped',
      ]);
      expect(await jobs.list()).toHaveLength(1);
      expect(log.some((l) => l.includes('interrupted by a restart'))).toBe(true);
    });

    describe('from the saved state (onRestored)', () => {
      let restored: RestoredRecording[];
      let fresh: RecordingCapture;
      let consents: MemoryConsentStore;
      beforeEach(() => {
        // who heard the start cue is saved with the recording, so it outlives the process
        consents = new MemoryConsentStore();
        acks = new MemoryAckStore({ now: () => time, consents });
        capture = makeCapture();
      });
      const restart = async () => {
        restored = [];
        // a new process: memory is empty, the database and LiveKit are as they were
        acks = new MemoryAckStore({ now: () => time, consents });
        fresh = restarted({ acks, onRestored: (r) => restored.push(r) });
        const closed = await fresh.recoverInterrupted();
        await fresh.idle();
        return closed;
      };
      const events = async () => (await records.listRecordingEvents(REC)).map((e) => e.event);

      it('carries on recording when every file kept writing through the outage', async () => {
        await recordingWithTwoSpeakers();
        time += 60 * 60_000;
        expect(await restart()).toBe(0);
        expect(restored).toEqual([
          {
            campaignId: CAMPAIGN,
            recordingId: REC,
            startedAt: 1_000_000,
            paused: false,
            pausedAt: 0,
            capturingSince: time,
            why: 'carried-on',
          },
        ]);
        expect([...recorder.results.values()].map((r) => r.state)).toEqual(['active', 'active']);
        expect((await records.getRecording(REC))?.status).toBe('recording');
        expect(await jobs.list()).toHaveLength(0);
        expect(await events()).toEqual(['started', 'interrupted']);
      });

      it('carrying on, starts no second file and still waits for a newcomer to hear the cue', async () => {
        await recordingWithTwoSpeakers();
        await restart();
        publish('cy');
        fresh.onAck(CAMPAIGN);
        await fresh.idle();
        expect(recorder.started).toHaveLength(2);
        await acks.ack(CAMPAIGN, REC, 'cy');
        fresh.onAck(CAMPAIGN);
        await fresh.idle();
        expect(recorder.started).toHaveLength(3);
        await record(fresh, change('STOPPED'));
        await fresh.idle();
        expect((await records.listTracks(REC)).map((t) => t.speakerId).sort()).toEqual([
          'ann',
          'bo',
          'cy',
        ]);
        expect(await jobs.list(['queued'])).toHaveLength(1);
      });

      it('comes back paused when a file stopped during the outage, keeps what was said, and resumes for those who heard the cue', async () => {
        await recordingWithTwoSpeakers();
        recorder.finish('eg-2'); // bo's file ended while the server was down
        time += 60_000;
        expect(await restart()).toBe(0);
        expect(restored[0]).toMatchObject({
          paused: true,
          pausedAt: time,
          why: 'paused-by-restart',
        });
        expect(await events()).toEqual(['started', 'interrupted', 'paused']);
        // nothing goes on recording while it says paused: ann's file is stopped, both are kept
        expect(recorder.results.get('eg-1')?.state).toBe('complete');
        expect((await records.listTracks(REC)).map((t) => t.speakerId).sort()).toEqual([
          'ann',
          'bo',
        ]);
        // the DM resumes: new files for both, from the saved record of who heard the cue
        time += 60_000;
        await record(fresh, change('RESUMED'));
        await fresh.idle();
        expect(recorder.started).toHaveLength(4);
        expect(await events()).toEqual(['started', 'interrupted', 'paused', 'resumed']);
      });

      it('stays paused if it was paused, without registering its files twice', async () => {
        await recordingWithTwoSpeakers();
        time += 5_000;
        await record(capture, change('PAUSED'));
        await capture.idle();
        const pausedAt = time;
        expect(await records.listTracks(REC)).toHaveLength(2);
        time += 60_000;
        await restart();
        expect(restored[0]).toMatchObject({ paused: true, pausedAt, why: 'was-paused' });
        expect(await events()).toEqual(['started', 'paused', 'interrupted']);
        expect(await records.listTracks(REC)).toHaveLength(2);
      });

      it('comes back paused when LiveKit cannot be asked, and stops the leftover files once it answers', async () => {
        await recordingWithTwoSpeakers();
        recorder.failListing = true;
        await restart();
        expect(restored[0]).toMatchObject({ paused: true, why: 'paused-by-restart' });
        expect([...recorder.results.values()].map((r) => r.state)).toEqual(['active', 'active']);
        recorder.failListing = false;
        fresh.tick();
        await fresh.idle();
        expect([...recorder.results.values()].map((r) => r.state)).toEqual([
          'complete',
          'complete',
        ]);
        expect(await records.listTracks(REC)).toHaveLength(2);
      });

      it('finishes a stop the restart cut short: files kept, closed, processing queued', async () => {
        await recordingWithTwoSpeakers();
        time += 10_000;
        await capture.persist(change('STOPPED')); // saved, then the server went down before finishing
        const stoppedAt = time;
        time += 60_000;
        expect(await restart()).toBe(1);
        expect(restored).toEqual([]);
        expect([...recorder.results.values()].map((r) => r.state)).toEqual([
          'complete',
          'complete',
        ]);
        expect(await records.listTracks(REC)).toHaveLength(2);
        expect(await records.getRecording(REC)).toMatchObject({ status: 'stopped', stoppedAt });
        expect(await jobs.list(['queued'])).toHaveLength(1);
      });
    });

    it('closing a paused recording does not register its files twice', async () => {
      await recordingWithTwoSpeakers();
      await record(capture, change('PAUSED'));
      await capture.idle();
      expect(await records.listTracks(REC)).toHaveLength(2);
      expect(await restarted().recoverInterrupted()).toBe(1);
      expect(await records.listTracks(REC)).toHaveLength(2);
      expect((await records.getRecording(REC))?.status).toBe('stopped');
    });

    it('does not touch another recording’s egresses', async () => {
      await recordingWithTwoSpeakers();
      recorder.started.push({
        egressId: 'eg-other',
        trackSid: 'sid-x',
        filepath: '/out/someone-elses/zed@{time}',
        at: time,
      });
      recorder.results.set('eg-other', { state: 'active' });
      await restarted().recoverInterrupted();
      expect(recorder.results.get('eg-other')).toEqual({ state: 'active' });
    });

    it('marks the recording failed, loudly, when LiveKit cannot be asked', async () => {
      await recordingWithTwoSpeakers();
      recorder.failListing = true;
      expect(await restarted().recoverInterrupted()).toBe(1);
      expect((await records.getRecording(REC))?.status).toBe('failed');
      expect(await jobs.list()).toHaveLength(0);
      expect(log.some((l) => l.includes('could not recover'))).toBe(true);
    });
  });
});

describe('purging earlier audio when a session starts', () => {
  const OLD = 'rec-old';
  const seed = async (
    id: string,
    campaignId: string,
    status: 'processed' | 'processing' | 'stopped' | 'failed',
    purgedAt: number | null = null,
  ) => {
    await records.putRecording({ id, campaignId, startedAt: 1, stoppedAt: 2, status });
    await records.putTrack({
      id: `${id}-t`,
      recordingId: id,
      speakerId: 'u1',
      speakerName: 'U1',
      filePath: `/out/${id}.ogg`,
      startOffsetMs: 0,
      private: false,
      transcribedAt: null,
      purgedAt,
    });
  };
  const withRule = (on: boolean) => {
    capture = new RecordingCapture({
      recorder,
      records,
      jobs,
      acks,
      dir: '/out/',
      speakerName: async () => 'n',
      purgeOnNextSession: async () => on,
      now: () => time,
      log: (l) => log.push(l),
      sleep: async () => {
        time += 100;
      },
      pollMs: 100,
    });
  };
  const purgeJobs = async () =>
    (await jobs.list()).filter((j) => j.kind === 'purge-recording').map((j) => j.recordingId);

  it('queues a purge for this campaign’s earlier processed recordings, and logs it', async () => {
    withRule(true);
    await seed(OLD, CAMPAIGN, 'processed');
    await record(capture, change('STARTED'));
    await capture.idle();
    expect(await purgeJobs()).toEqual([OLD]);
    expect(log.some((l) => l.includes(OLD))).toBe(true);
  });

  it('does nothing when the setting is off (the default) or absent', async () => {
    withRule(false);
    await seed(OLD, CAMPAIGN, 'processed');
    await record(capture, change('STARTED'));
    await capture.idle();
    expect(await purgeJobs()).toEqual([]);
  });

  it('never touches a recording that is not fully processed, already purged, or another campaign’s', async () => {
    withRule(true);
    await seed('r-proc', CAMPAIGN, 'processing');
    await seed('r-stop', CAMPAIGN, 'stopped');
    await seed('r-fail', CAMPAIGN, 'failed');
    await seed('r-gone', CAMPAIGN, 'processed', 5);
    await seed('r-other', 'camp-2', 'processed');
    await record(capture, change('STARTED'));
    await capture.idle();
    expect(await purgeJobs()).toEqual([]);
  });

  it('still starts the recording if the rule cannot be read', async () => {
    capture = new RecordingCapture({
      recorder,
      records,
      jobs,
      acks,
      dir: '/out/',
      speakerName: async () => 'n',
      purgeOnNextSession: async () => {
        throw new Error('db down');
      },
      now: () => time,
      log: (l) => log.push(l),
    });
    await record(capture, change('STARTED'));
    await capture.idle();
    expect((await records.getRecording(REC))?.status).toBe('recording');
    expect(log.some((l) => l.includes('failed'))).toBe(true);
  });
});
