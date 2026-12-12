import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { extractWindowWav } from '../../src/lib/ffmpeg.js';
import { JobCancelledError, runInJob } from '../../src/lib/jobs/jobContext.js';
import { runTool } from '../../src/lib/tool.js';

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe('runTool', () => {
  it('stops a tool that hangs, and says so', async () => {
    const started = Date.now();
    await expect(runTool('sleep', ['30'], { timeoutMs: 200 })).rejects.toThrow(
      /took longer than .* and was stopped/,
    );
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('stops a tool when the operator cancels the job', async () => {
    const abort = new AbortController();
    const running = runInJob({ signal: abort.signal, progress: () => undefined }, () =>
      runTool('sleep', ['30'], { timeoutMs: 60_000 }),
    );
    setTimeout(() => abort.abort(new JobCancelledError()), 100);
    await expect(running).rejects.toBeInstanceOf(JobCancelledError);
  });

  it('returns the output of a tool that finishes', async () => {
    expect((await runTool('echo', ['hello'], { timeoutMs: 5_000 })).stdout.trim()).toBe('hello');
  });
});

describe.runIf(hasFfmpeg)('extractWindowWav (real ffmpeg)', () => {
  it('cuts a window that starts on the right sample, with -ss before -i', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'vtt-cut-'));
    try {
      const src = path.join(dir, 'track.ogg');
      // 60 s of silence, then a 1 s tone: as Egress writes it, Opus in Ogg at 48 kHz
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'anullsrc=r=48000:cl=mono',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1000:sample_rate=48000:duration=1',
        '-filter_complex',
        '[0]atrim=duration=60[s];[s][1]concat=v=0:a=1[a]',
        '-map',
        '[a]',
        '-c:a',
        'libopus',
        src,
      ]);
      const out = path.join(dir, 'w.wav');
      await extractWindowWav(src, { startMs: 59_500, endMs: 61_000 }, out);
      const wav = await readFile(out);
      const data = wav.indexOf('data') + 8; // ffmpeg may write a LIST chunk before the samples
      const samples = new Int16Array(
        wav.buffer.slice(wav.byteOffset + data, wav.byteOffset + wav.length),
      );
      const first = samples.findIndex((v) => Math.abs(v) > 1000);
      // the tone starts 0.5 s into the window: sample 8000 at 16 kHz, give or take a couple
      expect(Math.abs(first - 8000)).toBeLessThan(5);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
