//! Tauri event names emitted to the panel pages. Mirrored in `shared/src/consts/index.ts` — Rust
//! can't import the TS package (CLAUDE.md §3), so the names are duplicated and must be kept in
//! step by hand.

pub const PANEL_TOGGLE_EVENT: &str = "panel:toggle";
/// The Hotkeys tab's view of the keys, whenever it changes.
pub const KEYS_CHANGED_EVENT: &str = "keys:changed";
pub const MICROPHONE_STATE_EVENT: &str = "livekit:microphone";
pub const SPEAKERS_STATE_EVENT: &str = "livekit:speakers";

/// The wire-protocol version this app speaks. Mirrors `PROTOCOL_VERSION` in `shared/src/consts/index.ts`
/// (a test below fails if they differ). Bump both in the same change that alters a REST or WebSocket contract;
/// that is also a MINOR version bump (docs/architecture/VERSIONING-AND-DEPLOYMENT.md).
pub const PROTOCOL_VERSION: u32 = 7;
/// Sent on every request to the server, which answers `426 update_required` if it speaks another version.
pub const PROTOCOL_HEADER: &str = "x-vtt-protocol";

#[cfg(test)]
#[path = "../test/consts.rs"]
mod protocol_tests;
