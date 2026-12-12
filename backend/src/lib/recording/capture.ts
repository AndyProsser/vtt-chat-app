import { randomUUID } from 'node:crypto';

import {
  PROCESS_RECORDING_JOB,
  PURGE_RECORDING_JOB,
  type JobQueue,
  type RecordsStore,
} from '@vtt-chat-app/ai';
import type { ChatKind } from '@vtt-chat-app/shared';

import type { AckStore } from './ackStore.js';
import type { RecordingChange } from './recordingState.js';

export interface RecorderTrack {
  /** The LiveKit identity: the account id of whoever is speaking. */
  identity: string;
  trackSid: string;
  /** The DM's sound-effects track: kept as a private file, never transcribed. */
  effects?: boolean;
}

/** An egress LiveKit still has on record for a room, found again after a restart. */
export interface OrphanEgress {
  egressId: string;
  recordingId: string;
  identity: string;
  effects: boolean;
  /** The track it writes, when LiveKit says (so a resumed recording does not start a second file for it). */
  trackSid?: string;
}

/**
 * A recording that was open when the backend stopped, put back after the restart (see `recoverInterrupted`).
 * `why`: `carried-on` (audio capture never stopped, so it is still recording), `was-paused` (it was paused, and stays so),
 * `paused-by-restart` (capture stopped during the outage, or could not be checked: it comes back paused for the DM to resume).
 */
export interface RestoredRecording {
  campaignId: string;
  recordingId: string;
  startedAt: number;
  paused: boolean;
  pausedAt: number;
  capturingSince: number;
  why: 'carried-on' | 'was-paused' | 'paused-by-restart';
}

export interface EgressResult {
  state: 'active' | 'complete' | 'failed';
  /** Where Egress wrote the file (a path on the Egress host, shared with the worker). */
  file?: string;
  startedAtMs?: number;
  error?: string;
}

/** What the capture logic needs from LiveKit. The real one is `liveKitRecorder.ts`; tests use a fake. */
export interface TrackRecorder {
  listAudioTracks(room: string): Promise<RecorderTrack[]>;
  /** Starts recording one track to `filepath` and returns the egress id. */
  start(room: string, trackSid: string, filepath: string): Promise<string>;
  stop(egressId: string): Promise<void>;
  result(egressId: string): Promise<EgressResult>;
  /** Every track egress LiveKit has on record for `room`, so a restart can find what it left running. */
  orphans?(room: string): Promise<OrphanEgress[]>;
}

export interface CaptureDeps {
  recorder: TrackRecorder;
  records: RecordsStore;
  jobs: JobQueue;
  acks: AckStore;
  /** Directory the Egress service writes into (shared with the worker). */
  dir: string;
  /** The name a transcript shows for this account in this campaign. */
  speakerName: (campaignId: string, accountId: string) => Promise<string>;
  /**
   * Whether `audio-purge-next-session` is on (read at each recording start, so the CLI takes effect
   * at once). Absent means off.
   */
  purgeOnNextSession?: () => Promise<boolean>;
  /**
   * Which table cues are noted in the timeline (the operator's `RECORD_CUES`): `scene` changes, the DM's character
   * `voice`, party `groups` and individual `sounds` (by name; never their audio). Absent means scene changes only.
   */
  cues?: ReadonlySet<'scene' | 'voice' | 'groups' | 'sounds'>;
  /** The display name and category of one of the DM's sounds, for the timeline (ids mean nothing to a summary). */
  describeSound?: (soundId: string) => Promise<{ name: string; category: string } | undefined>;
  /** The names of the sounds in a scene's layers (the ambience), noted when the scene starts. */
  describeScene?: (sceneId: string) => Promise<string[]>;
  now?: () => number;
  newId?: () => string;
  log?: (line: string) => void;
  /**
   * Put an interrupted recording back after a restart (2026-12-12): the saved state is the truth, and the server's
   * recording flag is restored from it. Absent: every interrupted recording is closed and processed (the drill, tests).
   */
  onRestored?: (recording: RestoredRecording) => void;
  /** How long to wait for an egress to finish writing after it is stopped. */
  finalizeTimeoutMs?: number;
  /**
   * How long after a stop a file LiveKit still calls "active" is given up on, so the stop can finish and processing is
   * queued with what was saved (default 30 minutes). A stuck file must never hold a recording open for good.
   */
  giveUpMs?: number;
  /**
   * Someone heard the start cue and is talking, but no file could be started for them for {@link notCapturedAfterMs}
   * (Egress refused or failed). Called once per person per recording, so the table can be told.
   */
  onNotCaptured?: (campaignId: string, recordingId: string, accountId: string) => void;
  /** Default 60 seconds. */
  notCapturedAfterMs?: number;
  pollMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

interface Segment {
  egressId: string;
  identity: string;
  effects: boolean;
}

interface Live {
  recordingId: string;
  startedAt: number;
  capturing: boolean;
  /** LiveKit could not be asked what kept running during a restart: ask again, and stop this recording's leftovers. */
  sweep?: boolean;
  /** When it was stopped (the saved `stopped` event), while its files are being finished. */
  stoppedAt?: number;
  /** Tracks being written right now, by track sid. */
  segments: Map<string, Segment>;
  /** Loops running that were noted by name, so their stop can be named. */
  loops: Map<string, string>;
  /** The last voice groups noted (a fingerprint), so an unchanged `party.state` is not noted twice. */
  groups: string;
  /** The DM's character voice as last noted. */
  voice: string;
  /** Since when each person who heard the cue has been publishing without a file being written for them. */
  waiting: Map<string, number>;
  /** Who the table has already been told about (see `onNotCaptured`). */
  warned: Set<string>;
  /** When "the stop is retried" was last logged, so a long wait logs once a minute, not every tick. */
  retryLoggedAt?: number;
}

/** The timeline events that change whether a recording is capturing. */
const STATE_EVENTS = new Set(['started', 'paused', 'resumed', 'stopped']);

const UNSHOWABLE =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g;

/** Display text for the timeline: no control or invisible characters, one line, bounded. */
export function cleanCueText(value: unknown, max = 80): string {
  if (typeof value !== 'string') return '';
  return value.replace(UNSHOWABLE, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * Turns the server's recording flag into audio on disk and a job to process it.
 *
 * - **Who is recorded:** a player's track is recorded only after that player has acknowledged the
 *   start cue (CLAUDE.md §8.4), so a late joiner is never captured before hearing it. The
 *   reconciler runs on start, on every acknowledgement, and on a timer (late-published and
 *   re-published tracks need no webhooks).
 * - **Pause = stop, resume = start** (decided): pausing ends every file; resuming starts new ones.
 *   A speaker therefore has several tracks per recording; each carries its own start offset.
 * - **Stop** finalises every file into a `recording_tracks` row and queues one `process-recording` job.
 *
 * Nothing here ever throws into the realtime layer: a LiveKit/Egress outage is logged and retried by
 * the next tick, and the recording flag clients see is unaffected.
 */
export class RecordingCapture {
  private readonly live = new Map<string, Live>();
  /** Recordings that were stopped but whose files and processing job are not all done yet: retried on every tick. */
  private readonly stopping = new Map<string, { campaignId: string; live: Live }>();
  private readonly chains = new Map<string, Promise<void>>();
  /** Timer work already queued and not yet run (a check per table, a retry per stop): never queued twice. */
  private readonly ticking = new Set<string>();
  /** Per table, the people in a private aside right now (the DM and one player): never captured while it lasts. */
  private readonly asides = new Map<string, Set<string>>();
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly log: (line: string) => void;
  private readonly sleep: (ms: number) => Promise<void>;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly deps: CaptureDeps) {
    this.now = deps.now ?? Date.now;
    this.newId = deps.newId ?? randomUUID;
    this.log = deps.log ?? (() => undefined);
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** Call from the realtime layer on every recording change, once {@link persist} has saved it. */
  onRecordingChange(change: RecordingChange): void {
    const { campaignId } = change;
    this.enqueue(campaignId, async () => {
      switch (change.event) {
        case 'STARTED':
          return this.started(change);
        case 'PAUSED':
          return this.paused(campaignId);
        case 'RESUMED':
          return this.resumed(campaignId);
        case 'STOPPED':
          return this.stopped(campaignId, change.at);
      }
    });
  }

  /** Whether this kind of cue is noted (scene changes only, unless the operator chose more). */
  private cueOn(kind: 'scene' | 'voice' | 'groups' | 'sounds'): boolean {
    return (this.deps.cues ?? new Set(['scene'])).has(kind);
  }

  /**
   * Call with every table frame the realtime layer sends (`only` is the audience of a frame meant for some
   * people, not everyone). The soundboard's frames are noted in the recording's timeline, so a transcript and
   * its summaries can say "…in the Drowned Crypt, a door creaked": scene changes by default; individual effects
   * and loops only when the operator listed `sounds` in `RECORD_CUES`. Only while audio is being captured (not
   * while paused), only as metadata (the effects' audio is never part of the recording), and **never a sound
   * played to chosen people only**: that is private.
   */
  onTableEvent(campaignId: string, type: string, data: unknown, only?: ReadonlySet<string>): void {
    if (only) return;
    const d = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
    if (type !== 'sound.play' && type !== 'sound.stop' && !type.startsWith('scene.')) return;
    if (type.startsWith('sound.') && !this.cueOn('sounds')) return;
    if (type.startsWith('scene.') && !this.cueOn('scene')) return;
    const at = this.now(); // when it happened, not when the queue got to it
    this.enqueue(campaignId, async () => {
      const live = this.live.get(campaignId);
      if (!live?.capturing) return;
      const note = (event: 'sound' | 'scene', detail: Record<string, unknown>) =>
        this.deps.records.addRecordingEvent({
          recordingId: live.recordingId,
          at,
          event,
          detail,
        });
      switch (type) {
        case 'scene.started': {
          const name = cleanCueText(d.name);
          if (!name) return;
          const ambience =
            typeof d.sceneId === 'string' && this.deps.describeScene
              ? await this.deps.describeScene(d.sceneId).catch(() => [])
              : [];
          const sounds = [...new Set(ambience.map((n) => cleanCueText(n)).filter(Boolean))].slice(
            0,
            8,
          );
          await note('scene', {
            action: 'start',
            sceneId: d.sceneId,
            name,
            ...(sounds.length > 0 ? { ambience: sounds } : {}),
          });
          return;
        }
        case 'scene.stopped':
          await note('scene', { action: 'stop', sceneId: d.sceneId });
          return;
        case 'sound.play': {
          const sound =
            typeof d.soundId === 'string' ? await this.deps.describeSound?.(d.soundId) : undefined;
          const name = cleanCueText(sound?.name);
          if (!name) return;
          const mode = d.mode === 'loop' ? 'loop' : 'oneshot';
          if (mode === 'loop' && typeof d.playId === 'string') live.loops.set(d.playId, name);
          await note('sound', {
            action: 'play',
            name,
            category: cleanCueText(sound?.category, 20),
            mode,
            ...(typeof d.layerId === 'string' ? { layerId: d.layerId } : {}),
          });
          return;
        }
        case 'sound.stop': {
          const playId = typeof d.playId === 'string' ? d.playId : undefined;
          const name = playId ? live.loops.get(playId) : undefined;
          if (playId) live.loops.delete(playId);
          else live.loops.clear();
          await note('sound', { action: 'stop', ...(name ? { name } : {}) });
          return;
        }
      }
    });
  }

  /**
   * Call after every change to the voice groups (`party.state`). A split or merge is a story moment, so it
   * is noted (who is in which group, by name) while capturing; an unchanged table is not noted again.
   */
  onPartyState(
    campaignId: string,
    state: {
      parties: { id: string; name: string }[];
      assignments: Record<string, string>;
      aside?: { dmId: string; playerId: string } | null;
    },
  ): void {
    this.noteAside(campaignId, state.aside ?? null);
    if (!this.cueOn('groups')) return;
    const at = this.now();
    this.enqueue(campaignId, async () => {
      const live = this.live.get(campaignId);
      if (!live?.capturing) return;
      const groups: { id: string; name: string; members: string[] }[] = [];
      for (const party of state.parties) {
        const ids = Object.entries(state.assignments)
          .filter(([, partyId]) => partyId === party.id)
          .map(([userId]) => userId)
          .sort();
        if (ids.length === 0) continue; // an empty group is not a split
        const members = await Promise.all(
          ids.map(async (id) => cleanCueText(await this.deps.speakerName(campaignId, id), 60)),
        );
        groups.push({ id: party.id, name: cleanCueText(party.name, 60), members: members.sort() });
      }
      const fingerprint = JSON.stringify(groups);
      if (fingerprint === live.groups || (live.groups === '' && groups.length === 0)) return;
      live.groups = fingerprint;
      await this.deps.records.addRecordingEvent({
        recordingId: live.recordingId,
        at,
        event: 'group',
        detail: { groups: groups.map(({ name, members }) => ({ name, members })) },
      });
    });
  }

  /**
   * A private aside started or ended. While it runs the DM's and the player's files are stopped and not restarted: what
   * they say to each other is never recorded, and is not in a transcript or summary. The timeline notes it by name only.
   * The set is updated at once (the reconciler must not restart those tracks), the file work is queued.
   */
  private noteAside(campaignId: string, aside: { dmId: string; playerId: string } | null): void {
    const before = this.asides.get(campaignId);
    const after = aside ? new Set([aside.dmId, aside.playerId]) : undefined;
    const same =
      (!before && !after) ||
      (before && after && before.size === after.size && [...after].every((id) => before.has(id)));
    if (same) return;
    if (after) this.asides.set(campaignId, after);
    else this.asides.delete(campaignId);
    const at = this.now();
    this.enqueue(campaignId, async () => {
      const live = this.live.get(campaignId);
      if (!live) return;
      if (aside) {
        await this.finishSegments(campaignId, live, true, new Set([aside.dmId, aside.playerId]));
        await this.deps.records.addRecordingEvent({
          recordingId: live.recordingId,
          at,
          event: 'aside',
          detail: {
            phase: 'start',
            player: cleanCueText(await this.deps.speakerName(campaignId, aside.playerId), 60),
          },
        });
      } else {
        await this.deps.records.addRecordingEvent({
          recordingId: live.recordingId,
          at,
          event: 'aside',
          detail: { phase: 'end' },
        });
        await this.reconcile(campaignId);
      }
    });
  }

  /**
   * The DM chose a character voice (`normal` ends it). Noted while capturing, by the DM's name; the same
   * voice twice in a row is noted once. The server learns of it from the DM's app (the voice runs in Rust).
   */
  onVoiceEffect(campaignId: string, accountId: string, voice: string): void {
    if (!this.cueOn('voice')) return;
    const clean = cleanCueText(voice, 24).toLowerCase();
    if (!clean) return;
    const at = this.now();
    this.enqueue(campaignId, async () => {
      const live = this.live.get(campaignId);
      if (!live?.capturing || live.voice === clean) return;
      live.voice = clean;
      await this.deps.records.addRecordingEvent({
        recordingId: live.recordingId,
        at,
        event: 'voice',
        detail: {
          voice: clean,
          by: cleanCueText(await this.deps.speakerName(campaignId, accountId), 60),
        },
      });
    });
  }

  /**
   * A line typed into the public chat. While a recording is open (capturing or paused) it goes into the
   * recording's timeline, so the transcript can show it among the spoken lines. Whispers never get here, and
   * out-of-character (`ooc`) lines are dropped here: this is the one filter that keeps them out of the
   * transcript, summaries and search (CHAT-COMMANDS.md).
   */
  onChat(
    campaignId: string,
    line: {
      senderId: string;
      senderName: string;
      text: string;
      at: number;
      kind?: ChatKind;
    },
  ): void {
    if (line.kind === 'ooc') return;
    this.enqueue(campaignId, async () => {
      const live = this.live.get(campaignId);
      if (!live) return;
      await this.deps.records.addRecordingEvent({
        recordingId: live.recordingId,
        at: line.at,
        event: 'chat',
        // The kind travels with the line so the worker can refuse an `ooc` one too (defence in depth).
        detail: {
          senderId: line.senderId,
          senderName: line.senderName,
          text: line.text,
          ...(line.kind ? { kind: line.kind } : {}),
        },
      });
    });
  }

  /**
   * Loot moving on the table. While a recording is open (capturing or paused, like chat) it goes into the
   * recording's timeline, so the summaries can say who got what: the DM's notes in full, the
   * players' tale only the notable items (decided 2026-11-17). Always on, like chat: it is the table's record,
   * not ambience, so `RECORD_CUES` does not gate it. Names only, as the table saw them.
   */
  onLoot(
    campaignId: string,
    event: 'dropped' | 'claimed' | 'removed',
    item: {
      name: string;
      quantity: number;
      kind: 'item' | 'coin';
      itemType: string;
      rarity: string | null;
      claimedBy: string | null;
      claimedFor: 'self' | 'party' | 'split' | 'assigned' | null;
      split: { shares: { userId: string; amount: number }[]; remainder: number } | null;
    },
  ): void {
    const at = this.now();
    this.enqueue(campaignId, async () => {
      const live = this.live.get(campaignId);
      if (!live) return;
      const nameOf = (id: string) =>
        this.deps.speakerName(campaignId, id).then((n) => cleanCueText(n, 60));
      const base = {
        name: cleanCueText(item.name, 120),
        quantity: item.quantity,
        kind: item.kind,
        itemType: item.itemType,
        rarity: item.rarity,
      };
      let detail: Record<string, unknown>;
      if (event === 'removed') detail = { action: 'removed', ...base };
      else if (item.claimedFor === 'assigned' && item.claimedBy)
        detail = { action: 'given', ...base, to: await nameOf(item.claimedBy) };
      else if (event === 'dropped') detail = { action: 'dropped', ...base };
      else if (item.claimedFor === 'split' && item.split)
        detail = {
          action: 'split',
          ...base,
          shares: await Promise.all(
            item.split.shares.map(async (sh) => ({
              name: await nameOf(sh.userId),
              amount: sh.amount,
            })),
          ),
          remainder: item.split.remainder,
        };
      else if (item.claimedBy === null) detail = { action: 'returned', ...base };
      else
        detail = {
          action: item.claimedFor === 'party' ? 'stored' : 'taken',
          ...base,
          by: await nameOf(item.claimedBy),
        };
      await this.deps.records.addRecordingEvent({
        recordingId: live.recordingId,
        at,
        event: 'loot',
        detail,
      });
    });
  }

  /** Call when a player has acknowledged the start cue: their track may now be recorded. */
  onAck(campaignId: string): void {
    this.enqueue(campaignId, () => this.reconcile(campaignId));
  }

  /** Re-checks every live recording, and retries every unfinished stop, on a timer. */
  startTicking(intervalMs = 5000): void {
    this.timer ??= setInterval(() => this.tick(), intervalMs);
    this.timer.unref();
  }

  /**
   * One timer tick (exposed for tests). A table's check, or a stop's retry, is queued only if the last one has run: a
   * slow or unreachable LiveKit must not pile up work behind a table (second review, 2026-12-12), where it would hold
   * up a stop (files recording past the stop cue) and every later change. Stops run in their own queue, so a stop
   * waiting for its files never holds up the table's next recording.
   */
  tick(): void {
    for (const campaignId of this.live.keys())
      this.once(campaignId, `check:${campaignId}`, () => this.reconcile(campaignId));
    for (const recordingId of this.stopping.keys())
      this.once(stopQueue(recordingId), stopQueue(recordingId), () =>
        this.finishStop(recordingId, false),
      );
  }

  private once(queue: string, flag: string, work: () => Promise<void>): void {
    if (this.ticking.has(flag)) return;
    this.ticking.add(flag);
    this.enqueue(queue, async () => {
      try {
        await work();
      } finally {
        this.ticking.delete(flag);
      }
    });
  }

  /**
   * Saves a recording change **before** anyone is told of it (2026-12-12): the server's recording state is part of the
   * audit trail and the boundary of a session's chat, timeline and processing, so it lives in the database, not only in
   * memory. Awaited by whoever made the change; if it fails the change is undone and refused. A stop keeps the status
   * `recording` until its files are finished and processing is queued, so a restart in between finishes the stop.
   */
  async persist(change: RecordingChange): Promise<void> {
    const { records } = this.deps;
    const { campaignId, recordingId } = change;
    if (change.event === 'STARTED')
      await records.putRecording({
        id: recordingId,
        campaignId,
        startedAt: change.startedAt,
        stoppedAt: null,
        status: 'recording',
      });
    await records.addRecordingEvent({
      recordingId,
      at: change.at,
      event: change.event.toLowerCase() as 'started' | 'paused' | 'resumed' | 'stopped',
    });
  }

  /** Stops the timer and waits for work in flight. */
  async close(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.idle();
  }

  /** Resolves when everything queued so far, and anything that queued, has finished (tests, shutdown). */
  async idle(): Promise<void> {
    while (this.chains.size > 0) await Promise.all(this.chains.values());
  }

  /**
   * After a restart: every recording the database still calls "recording". **The saved timeline is the truth**
   * (2026-12-12): the server's recording flag is put back from it (`onRestored`), and LiveKit is asked what kept writing.
   *
   * - Its last word was `stopped`: the stop is finished (files become tracks, processing is queued), retried until done.
   * - It was paused: it comes back paused.
   * - It was recording and **every file kept writing** through the outage: it carries on recording.
   * - It was recording but **a file stopped** (or none was running, or LiveKit cannot be asked): it comes back **paused**,
   *   with what was captured kept, so nothing is recorded that nobody chose to resume. The DM resumes it, and new files
   *   start for everyone who heard its start cue (saved with it, so the restart did not forget them).
   *
   * Without `onRestored` every interrupted recording is closed and processed, as before. Returns how many were closed.
   */
  async recoverInterrupted(): Promise<number> {
    let closed = 0;
    for (const r of await this.deps.records.listRecordings(1000)) {
      if (r.status !== 'recording' || this.live.has(r.campaignId) || this.stopping.has(r.id))
        continue;
      const events = await this.deps.records.listRecordingEvents(r.id);
      const stop = [...events].reverse().find((e) => STATE_EVENTS.has(e.event));
      if (stop?.event === 'stopped') {
        closed += 1;
        this.log(
          `recording ${r.id} was being stopped when the server went down; finishing the stop`,
        );
        const live: Live = {
          ...this.blankLive(r.id, r.startedAt, false),
          sweep: true,
          stoppedAt: stop.at,
        };
        this.stopping.set(r.id, { campaignId: r.campaignId, live });
        this.enqueue(stopQueue(r.id), () => this.finishStop(r.id, true));
        continue;
      }
      if (!this.deps.onRestored) {
        closed += 1;
        await this.recoverOne(r.id, r.campaignId, r.startedAt);
        continue;
      }
      await this.restoreOne(r.id, r.campaignId, r.startedAt, events);
    }
    return closed;
  }

  private blankLive(recordingId: string, startedAt: number, capturing: boolean): Live {
    return {
      recordingId,
      startedAt,
      capturing,
      segments: new Map(),
      loops: new Map(),
      groups: '',
      voice: 'normal',
      waiting: new Map(),
      warned: new Set(),
    };
  }

  /** Puts one interrupted recording back: carrying on, or paused (see {@link recoverInterrupted}). */
  private async restoreOne(
    recordingId: string,
    campaignId: string,
    startedAt: number,
    events: { event: string; at: number }[],
  ): Promise<void> {
    const { records } = this.deps;
    let wasPaused = false;
    let pausedAt = 0;
    for (const e of events) {
      if (e.event === 'paused') {
        wasPaused = true;
        pausedAt = e.at;
      } else if (e.event === 'resumed' || e.event === 'started') wasPaused = false;
    }
    let found: { orphan: OrphanEgress; state: EgressResult['state'] }[] = [];
    let unknown = false;
    try {
      found = await this.notYetTracks(
        recordingId,
        (await this.deps.recorder.orphans?.(campaignId)) ?? [],
      );
    } catch (error) {
      unknown = true;
      this.log(
        `recording ${recordingId}: LiveKit cannot be asked what kept running: ${String(error)}`,
      );
    }
    const running = found.filter((f) => f.state === 'active').length;
    const carryOn = !wasPaused && !unknown && running > 0 && running === found.length;
    const live: Live = { ...this.blankLive(recordingId, startedAt, carryOn), sweep: unknown };
    for (const { orphan } of found) live.segments.set(orphan.trackSid ?? orphan.egressId, orphan);
    this.live.set(campaignId, live);

    const now = this.now();
    await records.addRecordingEvent({ recordingId, at: now, event: 'interrupted' });
    let why: RestoredRecording['why'] = carryOn ? 'carried-on' : 'was-paused';
    if (!carryOn && !wasPaused) {
      // Capture did not survive the outage: pause it on the record, so the timeline and the apps agree.
      why = 'paused-by-restart';
      pausedAt = now;
      await records.addRecordingEvent({ recordingId, at: now, event: 'paused' });
    }
    this.log(
      `recording ${recordingId} was interrupted by a restart: ` +
        (carryOn
          ? `all ${running} file(s) kept writing, so it carries on`
          : why === 'was-paused'
            ? 'it was paused and stays paused'
            : unknown
              ? 'LiveKit cannot be asked, so it is paused (its leftover files are stopped once LiveKit answers)'
              : `${found.length - running} of ${found.length} file(s) stopped during the outage, so it is paused until the DM resumes it`),
    );
    this.deps.onRestored?.({
      campaignId,
      recordingId,
      startedAt,
      paused: !carryOn,
      pausedAt,
      // The "quiet" rule's clock starts again now: who spoke last was in the old process's memory.
      capturingSince: now,
      why,
    });
    // Paused: the files still running are stopped and every finished one becomes a track. Carrying on: nothing to do yet.
    this.enqueue(campaignId, () => this.reconcile(campaignId));
  }

  /**
   * This recording's egresses that are still running, or that finished without becoming a track yet, with their state.
   * LiveKit also lists the ones that ended before the restart (a pause ends every file) and were already registered:
   * those are left out, so no file becomes two tracks.
   */
  private async notYetTracks(
    recordingId: string,
    found: OrphanEgress[],
    known: ReadonlySet<string> = new Set(),
  ): Promise<{ orphan: OrphanEgress; state: EgressResult['state'] }[]> {
    const mine = found.filter((o) => o.recordingId === recordingId && !known.has(o.egressId));
    if (mine.length === 0) return [];
    const registered = new Set(
      (await this.deps.records.listTracks(recordingId)).map((t) => t.filePath),
    );
    const out: { orphan: OrphanEgress; state: EgressResult['state'] }[] = [];
    for (const orphan of mine) {
      const result = await this.deps.recorder.result(orphan.egressId);
      if (result.state === 'complete' && result.file && registered.has(result.file)) continue;
      out.push({ orphan, state: result.state });
    }
    return out;
  }

  /** The old close-on-restart path, kept for a capture with no `onRestored` (the restart drill). */
  private async recoverOne(recordingId: string, campaignId: string, startedAt: number) {
    const { records } = this.deps;
    this.log(`recording ${recordingId} was interrupted by a restart`);
    let mine: OrphanEgress[];
    try {
      mine = (
        await this.notYetTracks(recordingId, (await this.deps.recorder.orphans?.(campaignId)) ?? [])
      ).map((f) => f.orphan);
    } catch (error) {
      this.log(
        `could not recover recording ${recordingId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      await records.setRecordingStatus(recordingId, 'failed');
      await records.addRecordingEvent({ recordingId, at: this.now(), event: 'interrupted' });
      return;
    }
    if (mine.length === 0 && (await records.listTracks(recordingId)).length === 0) {
      await records.setRecordingStatus(recordingId, 'failed');
      await records.addRecordingEvent({ recordingId, at: this.now(), event: 'interrupted' });
      return;
    }
    const live = this.blankLive(recordingId, startedAt, false);
    for (const o of mine) live.segments.set(o.egressId, o);
    await records.addRecordingEvent({ recordingId, at: this.now(), event: 'interrupted' });
    await this.finishSegments(campaignId, live, true);
    await records.addRecordingEvent({ recordingId, at: this.now(), event: 'stopped' });
    await records.putRecording({
      id: recordingId,
      campaignId,
      startedAt,
      stoppedAt: this.now(),
      status: 'stopped',
    });
    await this.deps.jobs.enqueue({ kind: PROCESS_RECORDING_JOB, recordingId }, this.now());
    this.log(`recording ${recordingId}: recovered ${mine.length} egress(es); processing queued`);
  }

  // ---- internals ----

  /** Work in one queue (a table's, or a stop's) runs strictly in order; errors are logged, never thrown. */
  private enqueue(queue: string, work: () => Promise<void>): void {
    const previous = this.chains.get(queue) ?? Promise.resolve();
    const next = previous.then(work).catch((error: unknown) => {
      this.log(
        `capture error (${queue}): ${error instanceof Error ? error.message : String(error)}`,
      );
    });
    this.chains.set(queue, next);
    void next.then(() => {
      if (this.chains.get(queue) === next) this.chains.delete(queue);
    });
  }

  private async started(change: RecordingChange): Promise<void> {
    const { campaignId, recordingId } = change;
    this.live.set(campaignId, this.blankLive(recordingId, change.startedAt, true));
    await this.purgeEarlierAudio(campaignId, recordingId);
    await this.reconcile(campaignId);
  }

  /**
   * The optional "purge at the next session start" rule (RECORDING-AND-SUMMARIES.md): queues the ordinary
   * `purge-recording` job for this campaign's earlier recordings that are fully processed and still hold
   * audio. Never another campaign's, never one still queued/processing/failed, never the new one. A failure
   * here is logged and must not stop the new recording.
   */
  private async purgeEarlierAudio(campaignId: string, currentId: string): Promise<void> {
    try {
      if (!(await this.deps.purgeOnNextSession?.())) return;
      const { records, jobs } = this.deps;
      for (const r of await records.listRecordingsForCampaign(campaignId)) {
        if (r.id === currentId || r.campaignId !== campaignId || r.status !== 'processed') continue;
        const tracks = await records.listTracks(r.id);
        if (!tracks.some((t) => (t.purgedAt ?? null) === null)) continue;
        await jobs.enqueue({ kind: PURGE_RECORDING_JOB, recordingId: r.id }, this.now());
        this.log(`new session started: queued a purge of the raw audio of recording ${r.id}`);
      }
    } catch (error) {
      this.log(`audio purge at session start failed: ${String(error)}`);
    }
  }

  private async paused(campaignId: string): Promise<void> {
    const live = this.live.get(campaignId);
    if (!live) return;
    live.capturing = false;
    live.waiting.clear();
    // Also look for a file whose start timed out here but did start in LiveKit: it must not record through a pause.
    if (this.deps.recorder.orphans) live.sweep = true;
    await this.finishSegments(campaignId, live, true);
  }

  private async resumed(campaignId: string): Promise<void> {
    const live = this.live.get(campaignId);
    if (!live) return;
    live.capturing = true;
    await this.reconcile(campaignId);
  }

  /**
   * Stopped: every file is asked to stop and finished, then the recording is closed and processing queued. Failure-safe
   * (2026-12-12): if LiveKit or the database fails part way, the stop is kept and retried on every tick until it is
   * done, so no file goes on recording after the stop cue and the job is always queued.
   */
  private async stopped(campaignId: string, at: number): Promise<void> {
    const live = this.live.get(campaignId);
    if (!live) return;
    live.capturing = false;
    live.stoppedAt = at;
    // A file whose start timed out here may still have started in LiveKit; the stop finds and stops it too, so nothing
    // records after the stop cue (second review, 2026-12-12).
    if (this.deps.recorder.orphans) live.sweep = true;
    this.live.delete(campaignId);
    this.stopping.set(live.recordingId, { campaignId, live });
    // In the stop's own queue: waiting for its files must not hold up the table's next recording.
    this.enqueue(stopQueue(live.recordingId), () => this.finishStop(live.recordingId, true));
  }

  /**
   * Finishes a stop: every file stopped and saved as a track, the recording closed, processing queued. The first try
   * waits for the files; the timer's retries only collect what has finished. After `giveUpMs` a file still not finished
   * (or a LiveKit that still cannot be asked) is given up on and logged, so processing goes ahead with what was saved.
   */
  private async finishStop(recordingId: string, wait: boolean): Promise<void> {
    const entry = this.stopping.get(recordingId);
    if (!entry) return;
    const { campaignId, live } = entry;
    const stuck =
      this.now() - (live.stoppedAt ?? this.now()) >= (this.deps.giveUpMs ?? 30 * 60_000);
    // The files it knows about are asked to stop first (all at once), then LiveKit is asked for any it does not know.
    await this.finishSegments(campaignId, live, true, undefined, wait);
    if (live.sweep) {
      const before = live.segments.size;
      try {
        await this.sweep(campaignId, live);
      } catch (error) {
        if (!stuck) throw error;
        live.sweep = false;
      }
      if (live.segments.size > before)
        await this.finishSegments(campaignId, live, true, undefined, wait);
    }
    if (live.sweep || live.segments.size > 0) {
      if (!stuck) {
        const now = this.now();
        if (wait || now - (live.retryLoggedAt ?? 0) >= 60_000) {
          live.retryLoggedAt = now;
          throw new Error(
            `recording ${recordingId}: ${live.segments.size} file(s) not finished yet; the stop is retried`,
          );
        }
        return;
      }
      const who = [...new Set([...live.segments.values()].map((s) => s.identity))].join(', ');
      this.log(
        `recording ${recordingId}: gave up on ${live.segments.size} file(s) (${who}) that never finished; ` +
          'processing goes ahead without them',
      );
      live.segments.clear();
      live.sweep = false;
    }
    await this.deps.records.putRecording({
      id: recordingId,
      campaignId,
      startedAt: live.startedAt,
      stoppedAt: live.stoppedAt ?? this.now(),
      status: 'stopped',
    });
    await this.deps.jobs.enqueue({ kind: PROCESS_RECORDING_JOB, recordingId }, this.now());
    this.stopping.delete(recordingId);
    await this.deps.acks.forget(campaignId, recordingId);
    this.log(`recording ${recordingId} stopped; processing queued`);
  }

  /**
   * Asks LiveKit again for this recording's files left from before a restart it could not be asked about then, and takes
   * them in to be stopped and finished: they belong to the stretch before the restart, which ended with it.
   */
  private async sweep(campaignId: string, live: Live): Promise<void> {
    const known = new Set([...live.segments.values()].map((s) => s.egressId));
    const left = await this.notYetTracks(
      live.recordingId,
      (await this.deps.recorder.orphans?.(campaignId)) ?? [],
      known,
    );
    for (const { orphan, state } of left) {
      if (state === 'active') await this.deps.recorder.stop(orphan.egressId).catch(() => undefined);
      live.segments.set(`left:${orphan.egressId}`, orphan);
    }
    live.sweep = false;
    if (left.length > 0)
      this.log(
        `recording ${live.recordingId}: found ${left.length} file(s) from before the restart`,
      );
  }

  /** Starts a file for every acknowledged speaker who is publishing and isn't being recorded yet. */
  private async reconcile(campaignId: string): Promise<void> {
    const live = this.live.get(campaignId);
    if (!live) return;
    if (live.sweep) await this.sweep(campaignId, live);
    // Files that ended by themselves (the speaker left): register them and forget the segment. While not capturing
    // (paused, or put back paused after a restart), any file still running is asked to stop again.
    await this.finishSegments(campaignId, live, !live.capturing, undefined, false);
    if (!live.capturing) return;

    const tracks = await this.deps.recorder.listAudioTracks(campaignId);
    const aside = this.asides.get(campaignId);
    const stillWaiting = new Set<string>();
    for (const track of tracks) {
      if (live.segments.has(track.trackSid)) continue;
      if (aside?.has(track.identity)) continue; // a private aside: not recorded
      // The consent rule: not captured until this player has heard this recording's start cue. `heard`, not the
      // expiring `hasAcked`: a resume, an aside's end or a voice reconnect starts a new file, and nobody hears the
      // cue again for those, so an expired answer would drop them from the rest of the session.
      if (!(await this.deps.acks.heard(campaignId, live.recordingId, track.identity))) continue;
      const filepath = `${this.deps.dir.replace(/\/+$/, '')}/${live.recordingId}/${track.identity}${track.effects ? '-effects' : ''}@{time}`;
      let egressId: string;
      try {
        egressId = await this.deps.recorder.start(campaignId, track.trackSid, filepath);
      } catch (error) {
        // One refusal (Egress busy, a timeout) must not skip everyone after this person: try them, and this one again
        // on the next tick. If it goes on, the table is told (onNotCaptured).
        this.log(
          `recording ${live.recordingId}: could not start capturing ${track.identity} (tried again shortly): ${String(error)}`,
        );
        if (!track.effects) this.noteWaiting(campaignId, live, track.identity, stillWaiting);
        continue;
      }
      live.segments.set(track.trackSid, {
        egressId,
        identity: track.identity,
        effects: track.effects === true,
      });
      this.log(`recording ${live.recordingId}: capturing ${track.identity}`);
    }
    for (const id of [...live.waiting.keys()]) if (!stillWaiting.has(id)) live.waiting.delete(id);
  }

  /** Someone who should be recorded is not: after `notCapturedAfterMs`, the table is told, once per recording. */
  private noteWaiting(
    campaignId: string,
    live: Live,
    identity: string,
    stillWaiting: Set<string>,
  ): void {
    stillWaiting.add(identity);
    const since = live.waiting.get(identity) ?? this.now();
    live.waiting.set(identity, since);
    if (live.warned.has(identity)) return;
    if (this.now() - since < (this.deps.notCapturedAfterMs ?? 60_000)) return;
    live.warned.add(identity);
    this.log(`recording ${live.recordingId}: ${identity} is still not being captured`);
    this.deps.onNotCaptured?.(campaignId, live.recordingId, identity);
  }

  /**
   * Turns finished egresses into `recording_tracks` rows. With `stopAll`, first asks **every** active egress to stop at
   * once (not one after another, each waiting its turn), then, with `wait`, waits for their files; otherwise only
   * collects the ones that already ended. `only` limits it to those speakers. One egress LiveKit cannot answer about is
   * logged and left for a later tick; it never stops the others being finished.
   */
  private async finishSegments(
    campaignId: string,
    live: Live,
    stopAll: boolean,
    only?: ReadonlySet<string>,
    wait = true,
  ): Promise<void> {
    const timeout = this.deps.finalizeTimeoutMs ?? 5 * 60_000;
    const poll = this.deps.pollMs ?? 500;
    const mine = [...live.segments].filter(([, s]) => !only || only.has(s.identity));
    if (stopAll)
      await Promise.all(
        mine.map(([, s]) => this.deps.recorder.stop(s.egressId).catch(() => undefined)),
      );
    const deadline = this.now() + timeout;
    for (const [sid, segment] of mine) {
      let result: EgressResult;
      try {
        result = await this.deps.recorder.result(segment.egressId);
        while (stopAll && wait && result.state === 'active' && this.now() < deadline) {
          await this.sleep(poll);
          result = await this.deps.recorder.result(segment.egressId);
        }
      } catch (error) {
        this.log(
          `recording ${live.recordingId}: could not ask about ${segment.identity}'s file (tried again later): ${String(error)}`,
        );
        continue;
      }
      if (result.state === 'active') continue; // still running; collect it on a later tick
      if (result.state === 'failed' || !result.file) {
        live.segments.delete(sid);
        this.log(
          `recording ${live.recordingId}: egress for ${segment.identity} failed: ${result.error ?? 'no file'}`,
        );
        continue;
      }
      await this.deps.records.putTrack({
        id: this.newId(),
        recordingId: live.recordingId,
        speakerId: segment.identity,
        speakerName: segment.effects
          ? 'Sound effects'
          : await this.deps.speakerName(campaignId, segment.identity),
        filePath: result.file,
        startOffsetMs: Math.max(0, (result.startedAtMs ?? live.startedAt) - live.startedAt),
        // Effects are kept for listening only: private tracks are never transcribed or shown.
        private: segment.effects,
        transcribedAt: null,
      });
      live.segments.delete(sid); // only once its track is saved, so a failed save is retried
    }
  }
}

/** The queue a stop's work runs in: its own, not the table's (see `tick`). */
const stopQueue = (recordingId: string): string => `stop:${recordingId}`;
