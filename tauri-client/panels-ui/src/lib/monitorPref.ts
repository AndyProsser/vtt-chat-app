import { STORAGE_KEYS } from '../consts/storage.js';

/** Whether the DM hears sound effects on their own speakers too. On unless they turned it off. */
export function readMonitorPref(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.monitorEffects) !== 'off';
  } catch {
    return true;
  }
}

export function writeMonitorPref(on: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEYS.monitorEffects, on ? 'on' : 'off');
  } catch {
    /* kept for this session only */
  }
}
