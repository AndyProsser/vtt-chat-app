import { describe, expect, it } from 'vitest';

import { useMicrophoneStore } from '../../src/lib/microphoneStore.js';

const { applyMic } = useMicrophoneStore.getState();

describe('microphoneStore', () => {
  it('starts muted, and not because anyone asked', () => {
    expect(useMicrophoneStore.getState().muted).toBe(true);
    expect(useMicrophoneStore.getState().requested).toBe(false);
  });

  it('applyMic replaces the value', () => {
    applyMic({ muted: false });
    expect(useMicrophoneStore.getState().muted).toBe(false);
    applyMic({ muted: true });
    expect(useMicrophoneStore.getState().muted).toBe(true);
  });

  it('applyMic no-ops when nothing changed', () => {
    applyMic({ muted: true });
    const before = useMicrophoneStore.getState();
    applyMic({ muted: true });
    expect(useMicrophoneStore.getState()).toBe(before);
  });

  it('remembers that the DM asked until the player unmutes, and an older core that says nothing means no', () => {
    applyMic({ muted: true, requested: true });
    expect(useMicrophoneStore.getState().requested).toBe(true);
    applyMic({ muted: false, requested: false });
    expect(useMicrophoneStore.getState().requested).toBe(false);
    applyMic({ muted: true });
    expect(useMicrophoneStore.getState().requested).toBe(false);
  });
});
