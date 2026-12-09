import { beforeEach, describe, expect, it } from 'vitest';

import { useStatusStore } from '../../src/lib/statusStore.js';

beforeEach(() => useStatusStore.setState({ status: 'offline', voiceProblem: null }));

describe('the status store', () => {
  it('keeps why voice did not connect for this player, and clears it', () => {
    useStatusStore.getState().applyVoiceProblem('Voice did not connect.');
    expect(useStatusStore.getState().voiceProblem).toBe('Voice did not connect.');
    expect(useStatusStore.getState().status).toBe('offline');
    useStatusStore.getState().applyVoiceProblem(null);
    expect(useStatusStore.getState().voiceProblem).toBeNull();
  });
  it('does not wake anyone when the problem is unchanged', () => {
    useStatusStore.getState().applyVoiceProblem('x');
    const before = useStatusStore.getState();
    useStatusStore.getState().applyVoiceProblem('x');
    expect(useStatusStore.getState()).toBe(before);
  });
});
