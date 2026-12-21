import sharp from 'sharp';

import type { MediaStorage } from './mediaStorage.js';

/** The width of a handout picture's preview: a list row, or a phone, needs no more (0.9.4, smaller pictures). */
export const PREVIEW_WIDTH = 480;

/** A saved picture whose longest side is beyond this is reduced to it. Anything within is kept as uploaded. */
export const ORIGINAL_MAX_SIDE = 4096;

/** The same pixel limit as the D&D Beyond portrait import: a decompression bomb is refused, not decoded. */
const MAX_INPUT_PIXELS = 64_000_000;

/** Where a picture's preview is kept in the same media storage: the id of the file plus its width. */
export const previewId = (mediaId: string): string => `${mediaId}-${PREVIEW_WIDTH}`;

/**
 * A WebP preview, at most {@link PREVIEW_WIDTH} wide and never enlarged, turned upright by its EXIF
 * orientation. An animated GIF gives its first frame. Throws if the picture cannot be read.
 */
export async function makePreview(bytes: Buffer): Promise<Buffer> {
  return sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .resize({ width: PREVIEW_WIDTH, withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer();
}

/**
 * The picture to store. Within {@link ORIGINAL_MAX_SIDE} it is the very same bytes (a map must still zoom
 * sharply); beyond it, it is reduced to fit, in its own format. A GIF is never touched, so it keeps animating.
 */
export async function capOriginal(bytes: Buffer, mime: string): Promise<Buffer> {
  if (mime === 'image/gif') return bytes;
  const image = sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS });
  const { width = 0, height = 0 } = await image.metadata();
  if (Math.max(width, height) <= ORIGINAL_MAX_SIDE) return bytes;
  const fit = image.rotate().resize(ORIGINAL_MAX_SIDE, ORIGINAL_MAX_SIDE, { fit: 'inside' });
  if (mime === 'image/jpeg') return fit.jpeg({ quality: 90 }).toBuffer();
  if (mime === 'image/webp') return fit.webp({ quality: 90 }).toBuffer();
  return fit.png().toBuffer();
}

/** Deletes a stored picture and its preview, so neither is left behind. */
export async function deleteWithPreview(media: MediaStorage, mediaId: string): Promise<void> {
  await media.delete(mediaId);
  await media.delete(previewId(mediaId));
}
