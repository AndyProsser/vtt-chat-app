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

  const ffmpeg = (() => {
    try {
      execFileSync('ffmpeg', ['-version']);
      return true;
    } catch {
      return false;
    }
  })();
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
