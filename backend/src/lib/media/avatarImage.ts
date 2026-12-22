import sharp from 'sharp';

/** A character portrait is shown small (a chip, a card), so 256 px square is all it ever needs (0.9.4). */
export const AVATAR_SIDE = 256;

/**
 * The picture to keep for an avatar: a 256 px square WebP, cropped to fill, turned upright by its EXIF
 * orientation. The desktop app already sends one this size; this makes it true for any client. Throws if the
 * picture cannot be read.
 */
export async function normaliseAvatar(bytes: Buffer): Promise<Buffer> {
  return sharp(bytes, { limitInputPixels: 64_000_000 })
    .rotate()
    .resize(AVATAR_SIDE, AVATAR_SIDE, { fit: 'cover' })
    .webp({ quality: 85 })
    .toBuffer();
}
