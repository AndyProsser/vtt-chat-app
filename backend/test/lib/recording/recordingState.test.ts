import { describe, expect, it } from 'vitest';

import { RecordingState } from '../../../src/lib/recording/recordingState.js';

describe('RecordingState start time', () => {
  it('records startedAt from the injected clock and keeps it across pause and resume', () => {
    let clock = 1000;
    const state = new RecordingState(
      () => 'rec-1',
      () => clock,
    );
    const started = state.start('c1');
    expect(started.startedAt).toBe(1000);
    clock = 9000;
    expect(state.pause('c1').startedAt).toBe(1000);
    expect(state.resume('c1').startedAt).toBe(1000);
    expect(state.current('c1')).toEqual({
      recordingId: 'rec-1',
      status: 'IN-PROGRESS',
      startedAt: 1000,
    });
  });

  it('restores a recording carried over a restart, paused or not, and then behaves as usual', () => {
    const state = new RecordingState(
      () => 'new',
      () => 5000,
    );
    state.restore('c', {
      recordingId: 'kept',
      startedAt: 1000,
      paused: true,
      pausedAt: 4000,
      capturingSince: 2000,
    });
    expect(state.current('c')).toEqual({ recordingId: 'kept', status: 'PAUSED', startedAt: 1000 });
    expect(state.resume('c')).toMatchObject({ recordingId: 'kept', event: 'RESUMED' });
    expect(state.isCapturing('c')).toBe(true);
    // a second restore for the same table changes nothing
    state.restore('c', {
      recordingId: 'x',
      startedAt: 1,
      paused: false,
      pausedAt: 0,
      capturingSince: 1,
    });
    expect(state.current('c')?.recordingId).toBe('kept');
    expect(state.stop('c')).toMatchObject({ recordingId: 'kept', event: 'STOPPED' });
  });

  it('lets only one of two tables starting at the same moment past a limit of one', async () => {
    let n = 0;
    const state = new RecordingState(() => `rec-${++n}`);
    const slowSave = () => new Promise<void>((r) => setTimeout(r, 5));
    const results = await Promise.allSettled([
      state.change('c1', 'start', slowSave, { maxTables: 1 }),
      state.change('c2', 'start', slowSave, { maxTables: 1 }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(state.activeCount()).toBe(1);
  });

  it('saves a change before it counts, and undoes it when the save fails', async () => {
    let n = 0;
    const state = new RecordingState(
      () => `r${++n}`,
      () => 1000,
    );
    const saved: string[] = [];
    await state.change('c', 'start', async (ch) => void saved.push(ch.event));
    expect(state.current('c')?.status).toBe('IN-PROGRESS');
    await expect(
      state.change('c', 'pause', async () => {
        throw new Error('database down');
      }),
    ).rejects.toThrow('database down');
    expect(state.current('c')?.status).toBe('IN-PROGRESS'); // undone
    await expect(
      state.change('d', 'start', async () => {
        throw new Error('database down');
      }),
    ).rejects.toThrow();
    expect(state.current('d')).toBeNull();
    expect(saved).toEqual(['STARTED']);
  });

  it('runs one change at a time per table, so a failed save never undoes a later change', async () => {
    const state = new RecordingState(
      () => 'r',
      () => 1000,
    );
    await state.change('c', 'start');
    let fail!: (e: Error) => void;
    const pausing = state.change(
      'c',
      'pause',
      () => new Promise<void>((_resolve, reject) => (fail = reject)),
    );
    const stopping = state.change('c', 'stop');
    await Promise.resolve();
    fail(new Error('database down'));
    await expect(pausing).rejects.toThrow();
    expect((await stopping).event).toBe('STOPPED');
    expect(state.current('c')).toBeNull();
  });
});
