import { DEFAULT_MIN_SILENCE_SEC, DEFAULT_SILENCE_NOISE_DB } from '../consts/index.js';
import { parseSilenceDetect, type TimeSpan } from './speechWindows.js';
import { runTool, TOOL_TIMEOUT_MS } from './tool.js';

/** ffmpeg prints silencedetect to stderr; a 4-hour track yields a lot of lines. */
const MAX_BUFFER = 64 * 1024 * 1024;

export async function probeDurationMs(file: string): Promise<number> {
  const { stdout } = await runTool(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file],
    { timeoutMs: TOOL_TIMEOUT_MS.probe },
  );
  const seconds = Number(stdout.trim());
  if (!Number.isFinite(seconds)) throw new Error(`could not read the duration of ${file}`);
  return Math.round(seconds * 1000);
}

export interface SilenceOptions {
  noiseDb?: number;
  minSilenceSec?: number;
}

/** The silent intervals of `file`, found with ffmpeg's `silencedetect`. */
export async function detectSilences(
  file: string,
  durationMs: number,
  options: SilenceOptions = {},
): Promise<TimeSpan[]> {
  const noise = options.noiseDb ?? DEFAULT_SILENCE_NOISE_DB;
  const minSilence = options.minSilenceSec ?? DEFAULT_MIN_SILENCE_SEC;
  const { stderr } = await runTool(
    'ffmpeg',
    [
      '-v',
      'info',
      '-nostats',
      '-i',
      file,
      '-af',
      `silencedetect=n=${noise}dB:d=${minSilence}`,
      '-f',
      'null',
      '-',
    ],
    { maxBuffer: MAX_BUFFER, timeoutMs: TOOL_TIMEOUT_MS.scan },
  );
  return parseSilenceDetect(stderr, durationMs);
}

/** Cuts `window` out of `file` as 16 kHz mono WAV, the format Whisper wants. */
export async function extractWindowWav(
  file: string,
  window: TimeSpan,
  outFile: string,
): Promise<void> {
  await runTool(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      // -ss before -i (2026-12-12): ffmpeg seeks in the file instead of decoding everything before the window, which made
      // each window of a long track slower than the last. Still sample-accurate, which the offsets depend on: when
      // re-encoding, ffmpeg decodes from the packet before and drops what precedes the time asked for (`-accurate_seek`,
      // on by default). Checked on a 1-hour Opus file: the same first sample either way, 150 times faster.
      '-ss',
      (window.startMs / 1000).toFixed(3),
      '-i',
      file,
      '-t',
      ((window.endMs - window.startMs) / 1000).toFixed(3),
      '-ar',
      '16000',
      '-ac',
      '1',
      '-c:a',
      'pcm_s16le',
      outFile,
    ],
    { timeoutMs: TOOL_TIMEOUT_MS.cut },
  );
}
