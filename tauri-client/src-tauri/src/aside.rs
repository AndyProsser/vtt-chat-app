//! The private talk, as the app needs to know it without a window open: is this player in one, so the
//! "end the talk" hotkey does something only when it should.

use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::Value;
use tauri::{AppHandle, Manager};

/// Whether this player (the DM or the one taken aside) is in a private talk right now.
#[derive(Default)]
pub struct InAside(AtomicBool);

/// Whether `user` is one of the two people in the talk a `party.state` describes.
pub fn involves(party_state: &Value, user: &str) -> bool {
    let talk = party_state.get("aside").filter(|a| a.is_object());
    let (dm, player) = (
        talk.and_then(|a| a.get("dmId")).and_then(Value::as_str),
        talk.and_then(|a| a.get("playerId")).and_then(Value::as_str),
    );
    // A talk needs both people; half a description is no talk.
    matches!((dm, player), (Some(d), Some(p)) if d == user || p == user)
}

/// Called with every `party.state`.
pub fn note_party_state(app: &AppHandle, data: &Value, self_id: &str) {
    app.state::<InAside>()
        .0
        .store(involves(data, self_id), Ordering::SeqCst);
}

/// The hotkey: ends the talk this player is in. Does nothing when there is none (no stray frame to the server).
pub fn end_if_in_talk(app: &AppHandle) {
    if !app.state::<InAside>().0.load(Ordering::SeqCst) {
        return;
    }
    let state = app.state::<crate::session::SessionState>();
    let _ = crate::session::send_for_campaign(&state, |campaign_id| {
        rust_sync::command_frame(
            "party.aside",
            serde_json::json!({ "campaignId": campaign_id, "userId": null }),
        )
    });
}

#[cfg(test)]
#[path = "../test/aside.rs"]
mod tests;
