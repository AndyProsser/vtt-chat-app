import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

/** The player's hotkeys as the shell holds them (`key_commands.rs`). Local to this app: nothing here reaches a server. */
export interface KeysView {
  /** `app`: changed here. `desktop`: the desktop holds them (Wayland). */
  source: 'app' | 'desktop';
  unavailable: string | null;
  /** The desktop holds the keys and its page for them can be opened. */
  canOpenSettings: boolean;
  actions: KeyRow[];
}

export interface KeyRow {
  id: string;
  label: string;
  key: string | null;
  problem: string | null;
}

export const keysGet = () => invoke<KeysView>('keys_get');
export const keysSet = (action: string, key: string | null) =>
  invoke<KeysView>('keys_set', { action, key });
export const keysOpenSettings = () => invoke<void>('keys_open_settings');
export const keysReset = () => invoke<KeysView>('keys_reset');
export const onKeysChanged = (handler: (view: KeysView) => void): Promise<UnlistenFn> =>
  listen<KeysView>('keys:changed', (event) => handler(event.payload));
