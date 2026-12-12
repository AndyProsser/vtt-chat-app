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
});
