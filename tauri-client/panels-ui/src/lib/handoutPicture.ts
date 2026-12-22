import { HANDOUT_PICTURE_CACHE, HANDOUT_THUMB_CACHE, HANDOUT_THUMB_PX } from '../consts/index.js';
import { campaignFile } from './tauriBridge.js';

/**
 * Pictures already fetched, newest use last. Bounded (second review, 2026-12-12): each entry is a whole file as a
 * data URL, and the app runs for days, so keeping every map anyone opened grew without end.
 */
const cache = new Map<string, Promise<string>>();

/** Small copies for the handouts list, by handout: a few KB each, so many more are kept than full pictures. */
const thumbs = new Map<string, Promise<string>>();

/** Forget a handout's cached pictures (their positions changed, or one was removed). */
export function forgetHandoutPictures(id: string): void {
  for (const key of [...cache.keys()]) if (key.startsWith(`${id}:`)) cache.delete(key);
  thumbs.delete(id);
}

/** One of a handout's files as a data URL, kept while it is among the last {@link HANDOUT_PICTURE_CACHE} used. */
export function handoutPicture(
  id: string,
  index = 0,
  fetchFile: (path: string) => Promise<string> = campaignFile,
): Promise<string> {
  const key = `${id}:${index}`;
  let found = cache.get(key);
  if (found) {
    cache.delete(key); // move to the newest end
    cache.set(key, found);
    return found;
  }
  found = fetchFile(`handouts/${id}/files/${index}`);
  cache.set(key, found);
  found.catch(() => cache.delete(key)); // a failed fetch may be tried again
  while (cache.size > HANDOUT_PICTURE_CACHE) cache.delete(cache.keys().next().value as string);
  return found;
}

/**
 * Whether the server makes handout previews (0.9.4). Assumed until a picture is found that the server has no preview
 * for: an older server answers 404 for the route, and then the whole session goes straight to the old way instead of
 * asking for every handout twice. A PDF has no preview either, so only a missing preview of a *picture* counts.
 */
let previewsSupported = true;

/** Forget what was learned about the server's previews (tests, and a change of server). */
export function resetPreviewSupport(): void {
  previewsSupported = true;
}

/**
 * A handout's first picture made small (at most {@link HANDOUT_THUMB_PX} wide) for the handouts list. A server from
 * 0.9.4 makes the small copy itself, so only that travels. An older one gets the 0.8.4 way (second review, 2026-12-12):
 * the full file is fetched once and shrunk here. Only the small copy is kept, outside the full-picture cache, so a list
 * of maps holds a few KB per map instead of whole files, and opening one in the viewer is unaffected.
 * Anything that is not a picture, or that cannot be shrunk, is passed on as it came.
 */
export function handoutThumbnail(
  id: string,
  fetchFile: (path: string) => Promise<string> = campaignFile,
  shrink: (dataUrl: string) => Promise<string> = shrinkPicture,
): Promise<string> {
  let found = thumbs.get(id);
  if (found) {
    thumbs.delete(id);
    thumbs.set(id, found);
    return found;
  }
  found = thumbnailFrom(id, fetchFile, shrink);
  thumbs.set(id, found);
  found.catch(() => thumbs.delete(id));
  while (thumbs.size > HANDOUT_THUMB_CACHE) thumbs.delete(thumbs.keys().next().value as string);
  return found;
}

async function thumbnailFrom(
  id: string,
  fetchFile: (path: string) => Promise<string>,
  shrink: (dataUrl: string) => Promise<string>,
): Promise<string> {
  if (previewsSupported) {
    const preview = await fetchFile(`handouts/${id}/files/0/preview`).catch(() => undefined);
    if (preview?.startsWith('data:image/')) return preview;
  }
  const full = await fetchFile(`handouts/${id}/files/0`);
  if (!full.startsWith('data:image/')) return full;
  // A picture the server made no preview for: an older server. Do not ask it again this session.
  previewsSupported = false;
  return shrink(full).catch(() => full);
}

/** Shrinks a picture (a data URL) to at most {@link HANDOUT_THUMB_PX} wide, as a JPEG data URL. */
async function shrinkPicture(dataUrl: string): Promise<string> {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  if (image.naturalWidth <= HANDOUT_THUMB_PX) return dataUrl;
  const scale = HANDOUT_THUMB_PX / image.naturalWidth;
  const canvas = document.createElement('canvas');
  canvas.width = HANDOUT_THUMB_PX;
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) return dataUrl;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

/** How many pictures are held (tests). */
export function cachedHandoutPictures(): number {
  return cache.size;
}

/** How many list thumbnails are held (tests). */
export function cachedHandoutThumbnails(): number {
  return thumbs.size;
}
