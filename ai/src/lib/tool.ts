import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { currentJobSignal } from './jobs/jobContext.js';

const execFileAsync = promisify(execFile);

/** How long one run of an external tool may take before it is killed (2026-12-12 review). */
export const TOOL_TIMEOUT_MS = {
  /** Reading a file's length. */
  probe: 2 * 60_000,
  /** Reading a whole track for silence: decoding hours of Opus takes minutes at most. */
  scan: 60 * 60_000,
  /** Cutting one window out of a track (fast since `-ss` comes before `-i`). */
  cut: 10 * 60_000,
  /** whisper.cpp on one window, on a slow CPU. */
  transcribe: 60 * 60_000,
} as const;

/**
 * Runs an external program (ffmpeg, ffprobe, whisper-cli) for a job. It is killed when it runs past `timeoutMs`, or
 * when the operator cancels the job (`vtt-admin jobs cancel`): before this, a tool that hung held the whole queue
 * forever, because the job's heartbeat kept its lease alive and cancelling could not reach it.
 */
export async function runTool(
  bin: string,
  args: string[],
  options: { timeoutMs: number; maxBuffer?: number },
): Promise<{ stdout: string; stderr: string }> {
  const signal = currentJobSignal();
  try {
    return await execFileAsync(bin, args, {
      timeout: options.timeoutMs,
      killSignal: 'SIGKILL',
      maxBuffer: options.maxBuffer ?? 1024 * 1024,
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    const e = error as NodeJS.ErrnoException & { killed?: boolean; signal?: string };
    if (signal?.aborted) throw signal.reason ?? error;
    if (e.killed && e.signal === 'SIGKILL')
      throw new Error(
        `${bin} took longer than ${Math.round(options.timeoutMs / 60_000)} min and was stopped`,
        { cause: error },
      );
    throw error;
  }
}
