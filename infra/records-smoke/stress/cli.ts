// The memory stress campaign's driver. Loads one staged session at a time into a server's memory pipeline
// (as already-transcribed rows plus one `process-recording` job), then scores what the pipeline made of it.
//
//   node infra/records-smoke/stress/cli.ts check [dir]
//   node infra/records-smoke/stress/cli.ts setup   --target local|vm   create the cast, the campaign and the DM's notes
//   node infra/records-smoke/stress/cli.ts adopt <email> --target …    hand the DM role to Andy (he joined with the invite)
//   node infra/records-smoke/stress/cli.ts load <n> [--length N] --target …   inject session n (refuses unless n-1 is processed);
//                                                                       --length N pads it to about N times as long (1 to 50)
//   node infra/records-smoke/stress/cli.ts status --target …           each stage's recording, job and last error
//   node infra/records-smoke/stress/cli.ts score <n> --target …        the report for the stage
//   node infra/records-smoke/stress/cli.ts next [--all] --target …     score the last stage, load the next
//   node infra/records-smoke/stress/cli.ts reset --target …            delete the campaign and forget it
//
// The server's address comes from VTT_API (and VTT_VM_SSH for `--target vm`), never from a file. No password or
// token is printed or stored in the state file.

import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { parseSession } from '../campaign-fixture.ts';
import { targetByName, type Target } from '../validation/target.ts';
import { adopt, createCampaign, readback, signIn } from './api.ts';
import { checkStress, loadStress, STRESS_DIR, type Stress } from './fixture.ts';
import { buildStageSql } from './inject.ts';
import { padSession, parseLength } from './pad.ts';
import { report, scorePlants } from './score.ts';
import { clearState, readState, stageGate, writeState, type State } from './state.ts';

const WEEK = 7 * 24 * 3600 * 1000;
const uuid = /^[0-9a-f-]{36}$/;

async function stageStatus(t: Target, recordingId: string) {
  // The newest process-recording job: a reprocess leaves the earlier, failed one behind.
  const row = await t.sql(
    `select r.status, coalesce(j.state,''), coalesce(j.attempts,0), replace(coalesce(j.last_error,''), E'\\n', ' ') from recordings r left join lateral (select state, attempts, last_error from jobs where recording_id = r.id and kind = 'process-recording' order by created_at desc limit 1) j on true where r.id = '${recordingId}'`,
  );
  const [status, job, attempts, error] = row.split('|');
  return { status, job, attempts, error };
}

async function mustState(target: string): Promise<State> {
  const s = await readState(target);
  if (!s) throw new Error('no campaign yet: run setup first');
  return s;
}

async function load(t: Target, stress: Stress, n: number, length = 1): Promise<void> {
  const state = await mustState(t.label);
  const prev = state.stagesLoaded.find((s) => s.n === n - 1);
  const st = prev ? await stageStatus(t, prev.recordingId) : undefined;
  const gate = stageGate(state, n, st?.status, st?.job);
  if (!gate.ok) throw new Error(gate.why);
  const script = stress.scripts.get(n);
  if (script === undefined) throw new Error(`no session ${n} in this campaign`);
  const parsed = parseSession(script, stress.campaign.cast, stress.catalogue, `session-${n}`);
  if (parsed.problems.length) throw new Error(parsed.problems.join('\n'));
  const cast = stress.campaign.cast;
  const events = padSession(
    parsed.events,
    length,
    cast.dm.name,
    cast.players.map((p) => p.name),
    n * 1000 + length,
  );
  const seats = await signIn(t, stress);
  const speakers = [...seats.values()].map((s) => ({ name: s.person.name, accountId: s.userId }));
  const recordingId = randomUUID();
  const jobId = randomUUID();
  const total = stress.campaign.sessions.length;
  const sql = buildStageSql({
    campaignId: state.campaignId,
    recordingId,
    startedAt: Date.now() - (total + 1 - n) * WEEK,
    events,
    speakers,
    jobId,
    now: Date.now(),
  });
  // The ids are ours (uuid-shaped); a malformed state file must not become SQL.
  if (![state.campaignId, recordingId, jobId].every((x) => uuid.test(x))) throw new Error('bad id');
  await t.sql(sql);
  state.stagesLoaded.push({ n, recordingId, jobId });
  await writeState(state);
  const spoken = events.reduce(
    (w, e) => w + (e.kind === 'directive' ? 0 : e.text.split(/\s+/).length),
    0,
  );
  console.log(
    `session ${n} loaded${length > 1 ? ` at ${length}x length (${spoken} words)` : ''}: recording ${recordingId}, job queued`,
  );
}

async function status(t: Target): Promise<{ allDone: boolean; failed: boolean }> {
  const state = await mustState(t.label);
  let allDone = state.stagesLoaded.length > 0;
  let failed = false;
  for (const s of state.stagesLoaded) {
    const x = await stageStatus(t, s.recordingId);
    if (x.status !== 'processed') allDone = false;
    if (x.status === 'failed' || x.job === 'failed') failed = true;
    console.log(
      `session ${s.n}: recording ${x.status}, job ${x.job || '-'} (attempts ${x.attempts})${x.error ? `\n  last error: ${x.error}` : ''}`,
    );
  }
  return { allDone, failed };
}

async function score(t: Target, stress: Stress, n: number): Promise<void> {
  const state = await mustState(t.label);
  const r = await readback(t, state, stress, n);
  console.log(report(n, scorePlants(stress.plants, stress.expect, n, r), r.repairs));
}

async function waitProcessed(t: Target, recordingId: string, maxHours = 24): Promise<boolean> {
  const until = Date.now() + maxHours * 3600 * 1000;
  while (Date.now() < until) {
    const x = await stageStatus(t, recordingId);
    if (x.status === 'processed') return true;
    if (x.status === 'failed' || x.job === 'failed') {
      console.log(`stopped: the job failed${x.error ? `: ${x.error}` : ''}`);
      return false;
    }
    await sleep(15_000);
  }
  console.log('stopped: still processing after the wait');
  return false;
}

async function next(t: Target, stress: Stress, all: boolean, length = 1): Promise<void> {
  const total = stress.campaign.sessions.length;
  for (;;) {
    const state = await mustState(t.label);
    const last = state.stagesLoaded.at(-1);
    if (last) {
      const x = await stageStatus(t, last.recordingId);
      if (x.status !== 'processed') {
        if (!all) {
          console.log(
            `session ${last.n} is ${x.status}${x.error ? `: ${x.error}` : ''}; not loading on top of it`,
          );
          return;
        }
        if (!(await waitProcessed(t, last.recordingId))) return;
      }
      await score(t, stress, last.n);
      if (last.n >= total) {
        console.log('all sessions done');
        return;
      }
    }
    await load(t, stress, (last?.n ?? 0) + 1, length);
    if (!all) return;
  }
}

async function main(): Promise<number> {
  const [cmd, ...rest] = process.argv.slice(2);
  const flag = (name: string) => {
    const i = rest.indexOf(name);
    return i >= 0 ? rest[i + 1] : undefined;
  };
  const dir = flag('--dir') ?? STRESS_DIR;
  const positional = rest.filter((x, i) => !x.startsWith('--') && !rest[i - 1]?.startsWith('--'));
  const stress = await loadStress(dir);
  if (cmd === 'check') {
    const r = checkStress(stress);
    for (const w of r.warnings) console.log(`note: ${w}`);
    for (const e of r.errors) console.error(`ERROR: ${e}`);
    console.log(`${r.errors.length} errors`);
    return r.errors.length ? 1 : 0;
  }
  const t = targetByName(flag('--target') ?? 'local');
  try {
    switch (cmd) {
      case 'setup': {
        const r = checkStress(stress);
        if (r.errors.length) throw new Error(`the fixture has errors:\n${r.errors.join('\n')}`);
        if (await readState(t.label))
          throw new Error('already set up for this target (reset first)');
        const seats = await signIn(t, stress);
        const { campaignId, invite } = await createCampaign(t, stress, seats);
        await writeState({ campaignId, target: t.label, stagesLoaded: [] });
        console.log(`campaign ${campaignId}`);
        console.log(`join it as yourself with the invite code ${invite}, then: adopt <your email>`);
        break;
      }
      case 'adopt': {
        const email = positional[0];
        if (!email) throw new Error('usage: adopt <email>');
        await adopt(t, await mustState(t.label), stress, email);
        console.log(`${email} is now the DM`);
        break;
      }
      case 'load':
        await load(t, stress, Number(positional[0]), parseLength(flag('--length')));
        break;
      case 'status': {
        const s = await status(t);
        if (s.failed) return 1;
        break;
      }
      case 'score':
        await score(t, stress, Number(positional[0]));
        break;
      case 'next':
        await next(t, stress, rest.includes('--all'), parseLength(flag('--length')));
        break;
      case 'reset': {
        const state = await readState(t.label);
        if (state) await t.admin('campaign', 'delete', state.campaignId, '--yes');
        await clearState(t.label);
        console.log('reset');
        break;
      }
      default:
        console.error(
          'usage: check | setup | adopt <email> | load <n> [--length N] | status | score <n> | next [--all] [--length N] | reset  (--target local|vm)',
        );
        return 2;
    }
    return 0;
  } catch (e) {
    console.error(`ERROR: ${(e as Error).message}`);
    return 1;
  } finally {
    await t.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(await main());
