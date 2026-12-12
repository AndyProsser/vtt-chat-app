import { describe, expect, it } from 'vitest';

import { HANDOUT_PICTURE_CACHE } from '../../src/consts/index.js';
import { cachedHandoutPictures, handoutPicture } from '../../src/lib/handoutPicture.js';

describe('handoutPicture', () => {
  it('keeps only the most recently used pictures', async () => {
    const fetched: string[] = [];
    const fetchFile = async (path: string) => {
      fetched.push(path);
      return `data:${path}`;
    };
    await handoutPicture('first', 0, fetchFile);
    for (let i = 0; i < HANDOUT_PICTURE_CACHE + 5; i++) {
      await handoutPicture(`h${i}`, 0, fetchFile);
      await handoutPicture('first', 0, fetchFile); // used again and again: stays
    }
    expect(cachedHandoutPictures()).toBe(HANDOUT_PICTURE_CACHE);
    expect(fetched.filter((p) => p.includes('/first/'))).toHaveLength(1);
    await handoutPicture('h0', 0, fetchFile); // dropped long ago: fetched again
    expect(fetched.filter((p) => p.includes('/h0/'))).toHaveLength(2);
  });
});
