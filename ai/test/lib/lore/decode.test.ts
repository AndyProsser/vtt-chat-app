import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { decodeNarration } from '../../../src/lib/lore/decode.js';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'vtt-decode-test-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const file = async (bytes: Buffer | string) => {
  const p = path.join(dir, 'in');
  await writeFile(p, bytes);
  return p;
};

describe('decodeNarration', () => {
  it.each([
    ['wav', Buffer.from('RIFF\0\0\0\0WAVEfmt ')],
    ['ogg', Buffer.from('OggS\0\0\0\0')],
    ['flac', Buffer.from('fLaC\0\0\0\0')],
    ['mov', Buffer.from('\0\0\0\x20ftypM4A ')],
    ['mp3', Buffer.from('ID3\x04\0\0\0\0')],
    ['mov', Buffer.from('\0\0\0\x20ftypiso5')],
    ['mov', Buffer.from('\0\0\0\x20ftypmp42')],
    ['matroska', Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])],
    ['mp3', Buffer.from([0xff, 0xfb, 0x90, 0x00])],
  ])(
    'has ffmpeg read it as %s and nothing else, from a file and nowhere else',
    async (format, bytes) => {
      const run = vi.fn(async () => ({ stdout: '', stderr: '' }));
      const input = await file(bytes);
      await decodeNarration(input, path.join(dir, 'out.wav'), run);
      const args = (run.mock.calls[0] as unknown as [string, string[]])[1];
      const before = args.slice(0, args.indexOf('-i'));
      expect(before.join(' ')).toContain('-protocol_whitelist file');
      expect(before.join(' ')).toContain(`-f ${format}`);
    },
  );

  it('refuses something that is none of them without running ffmpeg', async () => {
    const run = vi.fn();
    const input = await file('#EXTM3U\nhttp://example.invalid/a.ts\n');
    await expect(decodeNarration(input, path.join(dir, 'out.wav'), run)).rejects.toThrow();
    expect(run).not.toHaveBeenCalled();
  });

  it('refuses an MP4-shaped file of a kind no recorder makes', async () => {
    const run = vi.fn();
    const input = await file(Buffer.from('\0\0\0\x20ftypheic'));
    await expect(decodeNarration(input, path.join(dir, 'out.wav'), run)).rejects.toThrow();
    expect(run).not.toHaveBeenCalled();
  });

  const ffmpeg = (() => {
    try {
      execFileSync('ffmpeg', ['-version']);
      return true;
    } catch {
      return false;
    }
  })();
  // What phones actually send: Chrome's Opus in WebM, and Safari's AAC in a fragmented MP4.
  it.runIf(ffmpeg).each([
    ['Chrome', 'a.webm', ['-c:a', 'libopus']],
    ['Safari', 'a.mp4', ['-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov+default_base_moof']],
  ])('decodes what %s records', async (_browser, name, codec) => {
    const input = path.join(dir, name);
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=1', ...codec, input]);
    const out = path.join(dir, 'out.wav');
    await decodeNarration(input, out);
    expect((await readFile(out)).length).toBeGreaterThan(16_000);
  });

  it.runIf(ffmpeg)(
    'decodes a real file, and will not read a playlist dressed as an MP3',
    async () => {
      const ogg = path.join(dir, 'real.flac');
      execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=1', ogg]);
      const out = path.join(dir, 'out.wav');
      await decodeNarration(ogg, out);
      expect((await readFile(out)).subarray(0, 4).toString()).toBe('RIFF');
      const bad = await file('ID3\x04\0\0\0\0\0\0#EXTM3U\nfile:///etc/passwd\n');
      await expect(decodeNarration(bad, path.join(dir, 'bad.wav'))).rejects.toThrow();
    },
  );
});
