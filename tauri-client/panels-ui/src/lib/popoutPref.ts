import { STORAGE_KEYS } from '../consts/storage.js';

/** Whether this person wants every screen in a window of its own (a local choice, never sent to the server). */
export function readAlwaysPopout(storage: Pick<Storage, 'getItem'> = localStorage): boolean {
  try {
    return storage.getItem(STORAGE_KEYS.alwaysPopout) === '1';
  } catch {
    return false;
  }
}
