import { describe, expect, it } from 'vitest';

import {
  kindFields,
  lineFromFrame,
  lineFromHistory,
  MAX_LINES,
  mergeLines,
  whisperPeer,
} from '../../../src/lib/phone/chat.js';

const line = (id: string, at: number, over = {}) => ({
  id,
  at,
  fromId: 'a',
  fromName: 'Aria',
  toId: null,
  text: id,
  kind: 'chat' as const,
  ...over,
});

describe('chat lines', () => {
  it('reads a history row', () => {
    expect(
      lineFromHistory({
        id: '1',
        senderId: 'a',
        senderName: 'Aria',
        recipientId: null,
        text: 'hi',
        at: 5,
      }),
    ).toEqual(line('1', 5, { text: 'hi' }));
  });
  it('reads a live public line and a live whisper', () => {
    expect(
      lineFromFrame({ id: '1', at: 5, text: 'hi', from: { userId: 'a', name: 'Aria' } }),
    ).toEqual(line('1', 5, { text: 'hi' }));
    expect(
      lineFromFrame({
        id: '2',
        at: 6,
        text: 'psst',
        from: { userId: 'a', name: 'Aria' },
        to: { userId: 'b', name: 'Bo' },
      })?.toId,
    ).toBe('b');
  });
  it('ignores a frame that is not a line', () => {
    expect(lineFromFrame({ id: 1 })).toBeUndefined();
    expect(lineFromFrame(null)).toBeUndefined();
    expect(lineFromFrame({ id: 'x', at: 1, text: 2 })).toBeUndefined();
  });
  it('keeps one copy of a line that arrives twice, oldest first', () => {
    const merged = mergeLines([line('2', 20), line('1', 10)], [line('2', 20), line('3', 30)]);
    expect(merged.map((l) => l.id)).toEqual(['1', '2', '3']);
  });
  it('keeps only the newest lines when there are too many', () => {
    const many = Array.from({ length: MAX_LINES + 20 }, (_, i) => line(`m${i}`, i));
    const merged = mergeLines([], many);
    expect(merged).toHaveLength(MAX_LINES);
    expect(merged[0]?.id).toBe('m20');
  });
  it('names the other person in a whisper, from either side', () => {
    const w = line('w', 1, { fromId: 'a', toId: 'b' });
    expect(whisperPeer(w, 'a')).toBe('b');
    expect(whisperPeer(w, 'b')).toBe('a');
    expect(whisperPeer(line('p', 1), 'a')).toBeNull();
  });
});

describe('kind and language', () => {
  it('defaults a missing or unknown kind to chat and keeps lang only on say', () => {
    expect(kindFields(undefined, undefined)).toEqual({ kind: 'chat' });
    expect(kindFields('shout', 'elvish')).toEqual({ kind: 'chat' });
    // The server's own line about the table is kept as itself, not turned into chat.
    expect(kindFields('notice', undefined)).toEqual({ kind: 'notice' });
    expect(kindFields('ooc', 'elvish')).toEqual({ kind: 'ooc' });
    expect(kindFields('say', 'elvish')).toEqual({ kind: 'say', lang: 'elvish' });
    expect(kindFields('say', 'klingon')).toEqual({ kind: 'say' });
  });
  it('carries them through live frames and history rows', () => {
    expect(
      lineFromFrame({
        id: '1',
        at: 5,
        text: 'Hail',
        kind: 'say',
        lang: 'elvish',
        from: { userId: 'a', name: 'A' },
      }),
    ).toMatchObject({ kind: 'say', lang: 'elvish' });
    expect(
      lineFromHistory({
        id: '1',
        senderId: 'a',
        senderName: 'A',
        recipientId: null,
        text: 'x',
        at: 1,
        kind: 'do',
      }),
    ).toMatchObject({ kind: 'do' });
  });
});

describe('a character’s line (/npc) in the phone’s model', () => {
  it('keeps the speaker from a live frame and from History, and an absent account as null', () => {
    const live = lineFromFrame({
      id: 'm1',
      at: 1,
      text: 'Hi',
      kind: 'say',
      from: { userId: '', name: 'Gribbit' },
      speaker: 'Gribbit',
    });
    expect(live).toMatchObject({ fromName: 'Gribbit', speaker: 'Gribbit' });
    const old = lineFromHistory({
      id: 'm2',
      senderId: null,
      senderName: 'Gribbit',
      recipientId: null,
      text: 'Hi',
      at: 2,
      kind: 'say',
      speaker: 'Gribbit',
    });
    expect(old).toMatchObject({ fromId: null, fromName: 'Gribbit', speaker: 'Gribbit' });
    expect(
      lineFromFrame({ id: 'm3', at: 3, text: 'x', from: { userId: 'u', name: 'U' } }),
    ).not.toHaveProperty('speaker');
  });
});

describe('a whisper’s handout card (the welcome)', () => {
  const card = { handoutId: 'h1', title: 'Rules', kind: 'text', excerpt: 'Be kind' };
  const frame = {
    id: 'w',
    at: 1,
    text: 'Welcome',
    from: { userId: 'dm', name: 'Dee' },
    to: { userId: 'p' },
  };

  it('is read from a live frame and from a history row', () => {
    expect(lineFromFrame({ ...frame, card })?.card).toEqual(card);
    expect(
      lineFromHistory({
        id: 'w',
        at: 1,
        senderId: 'dm',
        senderName: 'Dee',
        recipientId: 'p',
        text: 'x',
        card,
      }).card,
    ).toEqual(card);
  });

  it('is left off when it is missing or malformed', () => {
    expect(lineFromFrame(frame)).not.toHaveProperty('card');
    expect(lineFromFrame({ ...frame, card: { title: 'no id' } })).not.toHaveProperty('card');
    expect(lineFromFrame({ ...frame, card: 'nope' })).not.toHaveProperty('card');
  });
});
