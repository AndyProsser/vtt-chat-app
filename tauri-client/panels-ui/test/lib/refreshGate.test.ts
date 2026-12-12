import { describe, expect, it } from 'vitest';

import { createRefreshGate } from '../../src/lib/refreshGate.js';

function setup(visible = true) {
  const state = { visible, reloads: 0, timers: [] as (() => void)[] };
  const gate = createRefreshGate({
    reload: () => (state.reloads += 1),
    isVisible: () => state.visible,
    delayMs: 1500,
    setTimer: (fn) => state.timers.push(fn),
    clearTimer: () => undefined,
  });
  const runTimers = () => {
    const due = state.timers.splice(0);
    for (const fn of due) fn();
  };
  return { state, gate, runTimers };
}

describe('createRefreshGate', () => {
  it('makes a burst of events one refresh', () => {
    const { state, gate, runTimers } = setup();
    for (let i = 0; i < 7; i++) gate.poke();
    expect(state.timers).toHaveLength(1);
    runTimers();
    expect(state.reloads).toBe(1);
    gate.poke();
    runTimers();
    expect(state.reloads).toBe(2);
  });

  it('fetches nothing while hidden, and refreshes once when shown', () => {
    const { state, gate, runTimers } = setup(false);
    gate.poke();
    gate.poke();
    expect(state.timers).toHaveLength(0);
    expect(state.reloads).toBe(0);
    state.visible = true;
    gate.shown();
    gate.shown();
    runTimers();
    expect(state.reloads).toBe(1);
  });

  it('owes the refresh if the window hid before the delay ran out', () => {
    const { state, gate, runTimers } = setup();
    gate.poke();
    state.visible = false;
    runTimers();
    expect(state.reloads).toBe(0);
    state.visible = true;
    gate.shown();
    expect(state.reloads).toBe(1);
  });

  it('a window shown with nothing owed does not refresh', () => {
    const { state, gate } = setup();
    gate.shown();
    expect(state.reloads).toBe(0);
  });
});
