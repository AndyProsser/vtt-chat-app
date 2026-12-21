import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import {
  capOriginal,
  deleteWithPreview,
  makePreview,
  ORIGINAL_MAX_SIDE,
  PREVIEW_WIDTH,
  previewId,
} from '../../../src/lib/media/handoutPreview.js';
import { MemoryMediaStorage } from '../../../src/lib/media/mediaStorage.js';

const picture = (width: number, height: number, format: 'png' | 'jpeg' = 'png') =>
  sharp({ create: { width, height, channels: 3, background: '#486' } })
    [format]()
    .toBuffer();

/** A two-frame animated GIF, each frame `size` square. */
const animatedGif = (size: number) => {
  // The frames must differ, or the encoder merges them into one.
  const frame = size * size * 3;
  const pixels = Buffer.concat([Buffer.alloc(frame, 40), Buffer.alloc(frame, 220)]);
  return sharp(pixels, {
    raw: { width: size, height: size * 2, channels: 3, pageHeight: size },
  })
    .gif()
    .toBuffer();
};

describe('makePreview', () => {
  it('makes a WebP 480 px wide from a large picture, keeping its shape', async () => {
    const preview = await makePreview(await picture(2000, 1000));
    const meta = await sharp(preview).metadata();
    expect(meta.format).toBe('webp');
    expect([meta.width, meta.height]).toEqual([PREVIEW_WIDTH, 240]);
  });

  it('never enlarges a small picture', async () => {
    const meta = await sharp(await makePreview(await picture(300, 200, 'jpeg'))).metadata();
    expect([meta.width, meta.height]).toEqual([300, 200]);
  });

  it('is a still, the first frame, for an animated GIF', async () => {
    const source = await animatedGif(600);
    expect((await sharp(source, { pages: -1 }).metadata()).pages).toBe(2);
    const meta = await sharp(await makePreview(source), { pages: -1 }).metadata();
    expect(meta.pages ?? 1).toBe(1);
  });

  it('refuses what is not a picture', async () => {
    await expect(makePreview(Buffer.from('not a picture'))).rejects.toThrow();
  });

  it('refuses a picture past the pixel limit', async () => {
    const huge = await sharp({
      create: { width: 9000, height: 8000, channels: 3, background: '#000' },
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    await expect(makePreview(huge)).rejects.toThrow();
  });
});

describe('capOriginal', () => {
  it('hands back the very same bytes when the picture is within the limit', async () => {
    const original = await picture(3000, 2000);
    expect(await capOriginal(original, 'image/png')).toBe(original);
  });

  it('reduces the longest side to the limit and keeps the format', async () => {
    const reduced = await capOriginal(await picture(6000, 1000), 'image/png');
    const meta = await sharp(reduced).metadata();
    expect(meta.format).toBe('png');
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBe(ORIGINAL_MAX_SIDE);
  });

  it('never touches a GIF', async () => {
    const gif = await animatedGif(100);
    expect(await capOriginal(gif, 'image/gif')).toBe(gif);
  });
});

describe('previewId and deleteWithPreview', () => {
  const id = '11111111-1111-1111-1111-111111111111';

  it('is the media id with -480, and passes the storage id check', () => {
    expect(previewId(id)).toBe(`${id}-480`);
    expect(previewId(id)).toMatch(/^[0-9a-fA-F-]{8,64}$/);
  });

  it('deletes a file and its preview together', async () => {
    const media = new MemoryMediaStorage();
    await media.put(id, Buffer.from('a'));
    await media.put(previewId(id), Buffer.from('b'));
    await deleteWithPreview(media, id);
    expect(media.files.size).toBe(0);
  });
});
