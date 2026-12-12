import { describe, expect, it } from 'vitest';

import { MemoryAckStore } from '../../../src/lib/recording/ackStore.js';

describe('MemoryAckStore', () => {
  it('lets the cue replay after 30 minutes, but keeps the player capturable for the whole recording', async () => {
    let time = 0;
    const acks = new MemoryAckStore({ now: () => time });
    await acks.ack('c', 'r', 'ann');
    time += 31 * 60_000;
    expect(await acks.hasAcked('c', 'r', 'ann')).toBe(false); // a rejoining app plays the cue again
    expect(await acks.heard('c', 'r', 'ann')).toBe(true); // but her audio is still recorded meanwhile
  });

  it('answers per recording and per player', async () => {
    const acks = new MemoryAckStore();
    await acks.ack('c', 'r1', 'ann');
    expect(await acks.heard('c', 'r2', 'ann')).toBe(false);
    expect(await acks.heard('c', 'r1', 'bo')).toBe(false);
    expect(await acks.heard('other', 'r1', 'ann')).toBe(false);
  });

  it('forgets a recording once it stops', async () => {
    const acks = new MemoryAckStore();
    await acks.ack('c', 'r', 'ann');
    await acks.ack('c', 'r2', 'bo');
    await acks.forget('c', 'r');
    expect(await acks.heard('c', 'r', 'ann')).toBe(false);
    expect(await acks.hasAcked('c', 'r', 'ann')).toBe(false);
    expect(await acks.heard('c', 'r2', 'bo')).toBe(true);
  });
});
