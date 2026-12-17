import { open } from 'node:fs/promises';

import { LORE_MP4_BRANDS } from '@vtt-chat-app/shared';

import { runTool, TOOL_TIMEOUT_MS } from '../tool.js';

type Run = (cmd: string, args: string[], options: { timeoutMs: number }) => Promise<unknown>;

/** The ffmpeg demuxer for the formats a narration may be in, by the file's first bytes. */
function demuxerOf(head: Buffer): string | undefined {
  const at = (offset: number, text: string) =>
    head.subarray(offset, offset + text.length).toString('latin1') === text;
  if (at(0, 'RIFF') && at(8, 'WAVE')) return 'wav';
  if (at(0, 'OggS')) return 'ogg';
  if (at(0, 'fLaC')) return 'flac';
  if (at(4, 'ftyp') && LORE_MP4_BRANDS.includes(head.subarray(8, 12).toString('latin1')))
    return 'mov';
  if (head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return 'matroska';
  if (at(0, 'ID3') || (head[0] === 0xff && ((head[1] ?? 0) & 0xe0) === 0xe0)) return 'mp3';
  return undefined;
}

/**
 * Turns an uploaded narration into a plain 16 kHz mono WAV. This is the only time ffmpeg sees the upload itself, and
 * it is told what the file is and that it may read files only: left to probe, ffmpeg will treat a playlist with an
 * audio-looking start as a playlist and fetch whatever it names. Everything downstream works from the WAV.
 */
export async function decodeNarration(
  file: string,
  outFile: string,
  run: Run = runTool,
): Promise<void> {
  const handle = await open(file, 'r');
  const head = Buffer.alloc(12);
  try {
    await handle.read(head, 0, head.length, 0);
  } finally {
    await handle.close();
  }
  const demuxer = demuxerOf(head);
  if (!demuxer) throw new Error('that file is not audio this server transcribes');
  await run(
    'ffmpeg',
    [
      ...['-y', '-v', 'error', '-nostdin'],
      ...['-protocol_whitelist', 'file', '-f', demuxer, '-i', file],
      ...['-vn', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', outFile],
    ],
    { timeoutMs: TOOL_TIMEOUT_MS.scan },
  );
}
