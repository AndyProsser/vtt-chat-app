/** The keys a hotkey may use, by the browser's `code`. The shell has the same list (`keys.rs`). */
const NAMED: Record<string, string> = {
  Space: 'Space',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
};

function keyName(code: string): string | null {
  const typed = /^(?:Key([A-Z])|Digit([0-9])|(F(?:[1-9]|1[0-9]|2[0-4])))$/.exec(code);
  if (typed) return typed[1] ?? typed[2] ?? typed[3] ?? null;
  return NAMED[code] ?? null;
}

export type KeyPress = Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>;

/** `Ctrl+Alt+V` for a key press, or null while it is only modifiers or a key that can't be used. */
export function chordFromEvent(e: KeyPress): string | null {
  const key = keyName(e.code);
  if (key === null) return null;
  const held = [
    e.ctrlKey && 'Ctrl',
    e.altKey && 'Alt',
    e.shiftKey && 'Shift',
    e.metaKey && 'Super',
  ].filter((m): m is string => typeof m === 'string');
  return [...held, key].join('+');
}
