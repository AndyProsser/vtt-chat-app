export const POPOUT_KEY = 'vtt.alwaysPopout';

/** Whether this person wants every screen in a window of its own (a local choice, never sent to the server). */
export function readAlwaysPopout(storage: Pick<Storage, 'getItem'> = localStorage): boolean {
  try {
    return storage.getItem(POPOUT_KEY) === '1';
  } catch {
    return false;
  }
}
