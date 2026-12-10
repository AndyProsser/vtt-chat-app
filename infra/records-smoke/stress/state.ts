// What the driver remembers between commands: which campaign, which stages are loaded. No secrets: account
// passwords live in a separate 0600 file (`accounts-<target>.json`) in the same folder.

import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

export interface Loaded {
  n: number;
  recordingId: string;
  jobId: string;
}
export interface State {
  campaignId: string;
  target: string;
  stagesLoaded: Loaded[];
}

export const STATE_DIR = path.join(homedir(), '.local/state/vtt-stress');
const file = (target: string) => path.join(STATE_DIR, `state-${target}.json`);

export async function readState(target: string): Promise<State | undefined> {
  return existsSync(file(target))
    ? (JSON.parse(await readFile(file(target), 'utf8')) as State)
    : undefined;
}
export async function writeState(s: State): Promise<void> {
  await mkdir(STATE_DIR, { recursive: true, mode: 0o700 });
  await writeFile(file(s.target), JSON.stringify(s, null, 2));
}
export async function clearState(target: string): Promise<void> {
  const { rm } = await import('node:fs/promises');
  await rm(file(target), { force: true });
}

/** Whether stage `n` may be loaded now. `recordingStatus` is the status of stage n-1's recording (if loaded). */
export function stageGate(
  state: Pick<State, 'stagesLoaded'>,
  n: number,
  recordingStatus: string | undefined,
  jobState?: string,
): { ok: true } | { ok: false; why: string } {
  if (state.stagesLoaded.some((s) => s.n === n))
    return { ok: false, why: `session ${n} is already loaded (reset to start again)` };
  if (n === 1) return { ok: true };
  if (!state.stagesLoaded.some((s) => s.n === n - 1))
    return { ok: false, why: `session ${n - 1} is not loaded yet` };
  if (recordingStatus !== 'processed')
    return {
      ok: false,
      why: `session ${n - 1} is ${recordingStatus ?? 'unknown'}${jobState ? ` (job ${jobState})` : ''}, not processed`,
    };
  return { ok: true };
}
