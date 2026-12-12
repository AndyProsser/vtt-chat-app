import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { logValkeyOutages, type ValkeyEvents } from '../../src/lib/valkeyLog.js';

describe('logValkeyOutages', () => {
  it('logs the first error, then at most one a minute, and the recovery', () => {
    const client = new EventEmitter();
    const lines: string[] = [];
    let t = 0;
    logValkeyOutages(
      client as unknown as ValkeyEvents,
      (l) => lines.push(l),
      () => t,
    );
    for (let i = 0; i < 30; i += 1) {
      client.emit('error', new Error('ECONNREFUSED'));
      t += 5_000; // a retry every 5 s for 150 s
    }
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('11 more');
    client.emit('ready');
    expect(lines.at(-1)).toContain('back after 150 s');
    client.emit('error', new Error('again'));
    expect(lines.at(-1)).toContain('again');
  });

  it('says nothing on the first ready, when nothing was down', () => {
    const client = new EventEmitter();
    const lines: string[] = [];
    logValkeyOutages(client as unknown as ValkeyEvents, (l) => lines.push(l));
    client.emit('ready');
    expect(lines).toEqual([]);
  });
});
