import { HANDOUT_PICTURE_CACHE } from '../consts/index.js';
import { campaignFile } from './tauriBridge.js';

/**
 * Pictures already fetched, newest use last. Bounded (second review, 2026-12-12): each entry is a whole file as a
 * data URL, and the app runs for days, so keeping every map anyone opened grew without end.
 */
const cache = new Map<string, Promise<string>>();

/** Forget a handout's cached pictures (their positions changed, or one was removed). */
export function forgetHandoutPictures(id: string): void {
  for (const key of [...cache.keys()]) if (key.startsWith(`${id}:`)) cache.delete(key);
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

/** How many pictures are held (tests). */
export function cachedHandoutPictures(): number {
  return cache.size;
}
