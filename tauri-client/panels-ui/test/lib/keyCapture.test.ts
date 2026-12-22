import { describe, expect, it } from 'vitest';

import { chordFromEvent } from '../../src/lib/keyCapture.js';

const press = (code: string, mods: Partial<Record<'ctrl' | 'alt' | 'shift' | 'meta', true>> = {}) =>
  chordFromEvent({
    code,
    ctrlKey: mods.ctrl === true,
    altKey: mods.alt === true,
    shiftKey: mods.shift === true,
    metaKey: mods.meta === true,
  });

describe('chordFromEvent', () => {
  it('writes modifiers in the app’s order', () => {
    expect(press('KeyV', { alt: true, ctrl: true })).toBe('Ctrl+Alt+V');
    expect(press('Digit1', { ctrl: true })).toBe('Ctrl+1');
    expect(press('PageUp', { meta: true, shift: true })).toBe('Shift+Super+PageUp');
    expect(press('F13')).toBe('F13');
  });
  it('waits for a real key and refuses the ones the app does not allow', () => {
    expect(press('ControlLeft', { ctrl: true })).toBeNull();
    expect(press('Enter', { ctrl: true })).toBeNull();
    expect(press('F25')).toBeNull();
  });
});
