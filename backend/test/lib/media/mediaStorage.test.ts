import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buffer } from 'node:stream/consumers';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DiskMediaStorage,
  openMedia,
  type MediaStorage,
} from '../../../src/lib/media/mediaStorage.js';

const ID = '0123456789abcdef';
const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

describe('opening a stored file to stream it', () => {
  it('gives the size and the same bytes from disk, and nothing for a missing file', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'media-'));
    dirs.push(dir);
    const disk = new DiskMediaStorage(dir);
    const bytes = Buffer.from('a handout, but longer than nothing');
    await disk.put(ID, bytes);
    const body = await disk.open(ID);
    expect(body?.size).toBe(bytes.length);
    expect((await buffer(body!.stream())).equals(bytes)).toBe(true);
    expect(await disk.open('fedcba9876543210')).toBeUndefined();
  });

  it('falls back to reading the file whole from a storage that cannot stream', async () => {
    const bytes = Buffer.from('xyz');
    const plain: MediaStorage = {
      put: async () => undefined,
      get: async (id) => (id === ID ? bytes : undefined),
      delete: async () => undefined,
    };
    const body = await openMedia(plain, ID);
    expect(body?.size).toBe(3);
    expect((await buffer(body!.stream())).toString()).toBe('xyz');
    expect(await openMedia(plain, 'other')).toBeUndefined();
  });
});
