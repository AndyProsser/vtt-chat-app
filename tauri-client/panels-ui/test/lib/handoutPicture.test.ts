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

describe('handoutThumbnail', () => {
  it('keeps only the small copy, passes on what is not a picture, and is forgotten with the handout', async () => {
    const {
      handoutThumbnail,
      cachedHandoutThumbnails,
      forgetHandoutPictures,
      resetPreviewSupport,
    } = await import('../../src/lib/handoutPicture.js');
    resetPreviewSupport();
    let fetches = 0;
    // An older server: it has no preview route.
    const fetchPicture = async (path = '') => {
      if (path.endsWith('/preview')) throw new Error('not_found');
      fetches += 1;
      return 'data:image/png;base64,BIG';
    };
    const shrink = async () => 'data:image/jpeg;base64,small';
    expect(await handoutThumbnail('map', fetchPicture, shrink)).toBe(
      'data:image/jpeg;base64,small',
    );
    expect(await handoutThumbnail('map', fetchPicture, shrink)).toBe(
      'data:image/jpeg;base64,small',
    );
    expect(fetches).toBe(1);
    expect(await handoutThumbnail('doc', async () => 'data:application/pdf;base64,X', shrink)).toBe(
      'data:application/pdf;base64,X',
    );
    expect(
      await handoutThumbnail('odd', fetchPicture, async () => Promise.reject(new Error('no'))),
    ).toBe('data:image/png;base64,BIG');
    forgetHandoutPictures('map');
    expect(cachedHandoutThumbnails()).toBe(2);
  });
});

describe('handoutThumbnail with a server that makes previews (0.9.4)', () => {
  it('asks for the preview alone, and does not shrink it', async () => {
    const { handoutThumbnail, resetPreviewSupport } =
      await import('../../src/lib/handoutPicture.js');
    resetPreviewSupport();
    const asked: string[] = [];
    const fetchFile = async (path: string) => {
      asked.push(path);
      return 'data:image/webp;base64,PREVIEW';
    };
    let shrunk = 0;
    const shrink = async () => {
      shrunk += 1;
      return 'x';
    };
    expect(await handoutThumbnail('p1', fetchFile, shrink)).toBe('data:image/webp;base64,PREVIEW');
    expect(asked).toEqual(['handouts/p1/files/0/preview']);
    expect(shrunk).toBe(0);
  });

  it('falls back to the whole file, shrunk, when the server has no previews, and stops asking', async () => {
    const { handoutThumbnail, resetPreviewSupport } =
      await import('../../src/lib/handoutPicture.js');
    resetPreviewSupport();
    const asked: string[] = [];
    const fetchFile = async (path: string) => {
      asked.push(path);
      if (path.endsWith('/preview')) throw new Error('not_found');
      return 'data:image/png;base64,BIG';
    };
    const shrink = async () => 'data:image/jpeg;base64,small';
    expect(await handoutThumbnail('o1', fetchFile, shrink)).toBe('data:image/jpeg;base64,small');
    expect(await handoutThumbnail('o2', fetchFile, shrink)).toBe('data:image/jpeg;base64,small');
    expect(asked).toEqual([
      'handouts/o1/files/0/preview',
      'handouts/o1/files/0',
      'handouts/o2/files/0',
    ]);
  });

  it('falls back when what comes back is not a picture', async () => {
    const { handoutThumbnail, resetPreviewSupport } =
      await import('../../src/lib/handoutPicture.js');
    resetPreviewSupport();
    const fetchFile = async (path: string) =>
      path.endsWith('/preview') ? 'data:application/pdf;base64,X' : 'data:image/png;base64,BIG';
    expect(await handoutThumbnail('n1', fetchFile, async () => 'data:image/jpeg;base64,s')).toBe(
      'data:image/jpeg;base64,s',
    );
  });
});
