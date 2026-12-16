export * from './chat.js';
export * from './bards.js';
export * from './gm.js';
export * from './limits.js';

/**
 * Tauri event names emitted by `src-tauri` and listened for in `panels-ui`.
 *
 * Mirrored in `tauri-client/src-tauri/src/consts.rs` — Rust is confined to `tauri-client/` and
 * can't import this package (CLAUDE.md §3), so the two sides are kept in sync by hand. Change
 * one, change the other.
 */
export const LIVEKIT_STATE_EVENT = 'livekit:state';
export const LIVEKIT_MICROPHONE_EVENT = 'livekit:microphone';
export const LIVEKIT_SPEAKERS_EVENT = 'livekit:speakers';
export const PANEL_TOGGLE_EVENT = 'panel:toggle';

/**
 * The wire-protocol version between the server and the desktop app (REST and WebSocket contracts, token and
 * recording/consent shapes). Bump it in the same change that alters any of them; that is also a MINOR version
 * bump (docs/architecture/VERSIONING-AND-DEPLOYMENT.md). Client and server must match on it.
 *
 * Mirrored in `tauri-client/src-tauri/src/consts.rs` (PROTOCOL_VERSION): keep the two in step by hand.
 */
export const PROTOCOL_VERSION = 7;
/** The header the app sends on every request so the server can refuse a client it cannot talk to. */
export const PROTOCOL_HEADER = 'x-vtt-protocol';

/**
 * A DM may delete a recorded session only when it is shorter than this (a test or a mistake); the server
 * enforces it, and the desktop app also shows the button only with dev builds on (Andy, 2026-11-18). Everything
 * else (audio, old sessions) is the operator's: retention settings and `vtt-admin`.
 */
export const DM_DELETE_MAX_MINUTES = 30;

/** The longest chat line (public or whisper), in characters. The server enforces it; composers check it first. */
export const CHAT_TEXT_MAX = 4000;
export * from './lore.js';
