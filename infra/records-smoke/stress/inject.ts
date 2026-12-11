// Builds the SQL that puts one staged session into a server as if it had been recorded and transcribed:
// a stopped recording, one already-transcribed track per speaker, the transcript, the timeline events
// (chat, scenes, stingers, loot) and one `process-recording` job. The worker does everything after that.
// Pure: it returns a string; `cli.ts` runs it through `Target.sql`.
//
// Lines the parser marks `absent` (whispers, /ooc, /dm, /tell, speech while paused or before the
// acknowledgement) are never inserted, exactly as the real server would never have stored them.

import { randomUUID } from 'node:crypto';

import { GAP_SECONDS, WORDS_PER_MINUTE, type Event } from '../campaign-fixture.ts';

/** A SQL string literal: single quotes doubled, nothing else changed. Used for every text value. */
export const sqlText = (s: string): string => `'${s.replace(/'/g, "''")}'`;
const sqlJson = (v: unknown): string => `${sqlText(JSON.stringify(v))}::jsonb`;

export interface StageInput {
  campaignId: string;
  recordingId: string;
  /** Epoch ms of the recording's start. */
  startedAt: number;
  events: Event[];
  speakers: { name: string; accountId: string }[];
  jobId: string;
  /** Epoch ms "now": `transcribed_at`, the job's creation. */
  now: number;
  /** Track ids (injectable so tests are deterministic). */
  newId?: () => string;
}

/** How long a typed line takes, in seconds (it is a beat in the timeline, not speech). */
const TYPE_SECONDS = 4;

const speechSeconds = (text: string): number =>
  (text.split(/\s+/).filter(Boolean).length / WORDS_PER_MINUTE) * 60 + GAP_SECONDS;

/**
 * Where the (never written) track files are said to be: under the Compose bundle's RECORDINGS_DIR, because the worker
 * refuses to delete a file outside it, which left `reset` waiting forever (0.8.3). A missing file deletes cleanly.
 */
const STRESS_AUDIO_DIR = '/out/stress';

export function buildStageSql(input: StageInput): string {
  const newId = input.newId ?? randomUUID;
  const { campaignId, recordingId, startedAt, speakers, jobId, now } = input;
  const rid = sqlText(recordingId);
  const trackOf = new Map(speakers.map((s) => [s.name, newId()]));
  const accountOf = new Map(speakers.map((s) => [s.name, s.accountId]));

  const segments = new Map<string, { start: number; end: number; text: string }[]>();
  const evs: { at: number; event: string; detail?: unknown }[] = [];
  let t = 0; // seconds since the recording started
  let stoppedAt = 0;
  let ended = false;

  for (const e of input.events) {
    if (e.kind === 'directive') {
      const ms = Math.round(t * 1000);
      switch (e.name) {
        case 'start':
          evs.push({ at: 0, event: 'started' });
          break;
        case 'stop':
          stoppedAt = ms;
          ended = true;
          evs.push({ at: ms, event: 'stopped' });
          break;
        case 'pause':
          evs.push({ at: ms, event: 'paused' });
          break;
        case 'resume':
          evs.push({ at: ms, event: 'resumed' });
          break;
        case 'scene':
          evs.push({ at: ms, event: 'scene', detail: { action: 'start', name: e.arg } });
          break;
        case 'stinger': {
          const [board, label] = e.arg.split('>').map((x) => x.trim());
          evs.push({
            at: ms,
            event: 'sound',
            detail: { action: 'play', name: label, category: board, mode: 'oneshot' },
          });
          break;
        }
        case 'loot': {
          const [item, who] = e.arg.split('|').map((x) => x.trim());
          evs.push({
            at: ms,
            event: 'loot',
            detail:
              who?.toLowerCase() === 'party'
                ? { action: 'stored', name: item, by: 'The party' }
                : { action: 'given', name: item, to: who },
          });
          break;
        }
        // handout, late-join, ack, leave, rejoin: nothing on the timeline the pipeline reads.
      }
      continue;
    }
    if (e.kind === 'type') {
      if (e.expect === 'captured') {
        evs.push({
          at: Math.round(t * 1000),
          event: 'chat',
          detail: {
            senderId: accountOf.get(e.who) ?? e.who,
            senderName: e.who,
            text: e.text,
          },
        });
      }
      t += TYPE_SECONDS;
      continue;
    }
    // spoken
    const dur = speechSeconds(e.text);
    if (e.expect === 'captured' && trackOf.has(e.who)) {
      const list = segments.get(e.who) ?? [];
      list.push({
        start: Math.round(t * 1000),
        end: Math.round((t + dur - GAP_SECONDS) * 1000),
        text: e.text,
      });
      segments.set(e.who, list);
    }
    t += dur;
  }
  if (!ended) stoppedAt = Math.round(t * 1000);

  const out: string[] = ['BEGIN;'];
  out.push(
    `INSERT INTO recordings (id, campaign_id, started_at, stopped_at, status) VALUES (${rid}, ${sqlText(campaignId)}, ${startedAt}, ${startedAt + stoppedAt}, 'stopped');`,
  );
  for (const s of speakers) {
    out.push(
      `INSERT INTO recording_tracks (id, recording_id, speaker_id, speaker_name, file_path, start_offset_ms, private, transcribed_at) VALUES (${sqlText(trackOf.get(s.name)!)}, ${rid}, ${sqlText(s.accountId)}, ${sqlText(s.name)}, ${sqlText(`${STRESS_AUDIO_DIR}/${recordingId}/${s.name}.ogg`)}, 0, false, ${now});`,
    );
  }
  const rows: string[] = [];
  for (const s of speakers) {
    (segments.get(s.name) ?? []).forEach((g, seq) =>
      rows.push(
        `(${sqlText(trackOf.get(s.name)!)}, ${seq}, ${g.start}, ${Math.max(g.end, g.start + 1)}, ${sqlText(g.text)})`,
      ),
    );
  }
  if (rows.length > 0)
    out.push(
      `INSERT INTO transcript_segments (track_id, seq, start_ms, end_ms, text) VALUES\n${rows.join(',\n')};`,
    );
  if (evs.length > 0) {
    out.push(
      `INSERT INTO recording_events (recording_id, at, event, detail) VALUES\n${evs
        .map(
          (v) =>
            `(${rid}, ${startedAt + v.at}, ${sqlText(v.event)}, ${v.detail === undefined ? 'NULL' : sqlJson(v.detail)})`,
        )
        .join(',\n')};`,
    );
  }
  out.push(
    `INSERT INTO jobs (id, kind, recording_id, campaign_id, max_attempts, run_after, created_at, updated_at) VALUES (${sqlText(jobId)}, 'process-recording', ${rid}, ${sqlText(campaignId)}, 5, ${now}, ${now}, ${now});`,
  );
  out.push('COMMIT;');
  return out.join('\n');
}
