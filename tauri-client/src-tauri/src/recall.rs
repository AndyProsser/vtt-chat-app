//! Recall (0.8.0): whether this DM's table offers it, read from the snapshot and the `recall.state` event the bridge
//! forwards. The tray item and the hotkey exist only while it does; a player's snapshot never carries `recall`.

use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::Value;
use tauri::{AppHandle, Manager};

/// Whether the connected table's Recall can be opened (learning or ready, and this person is its DM).
#[derive(Default)]
pub struct RecallAvailable(AtomicBool);

impl RecallAvailable {
    pub fn get(&self) -> bool {
        self.0.load(Ordering::Relaxed)
    }
}

/// What a forwarded event says about Recall: `Some(available)` for a snapshot or `recall.state`, `None` otherwise.
pub fn availability_from(event: &Value) -> Option<bool> {
    let open = |s: Option<&str>| matches!(s, Some("ready") | Some("learning"));
    match event.get("t").and_then(Value::as_str) {
        Some("snapshot") => Some(open(event.pointer("/d/recall").and_then(Value::as_str))),
        Some("recall.state") => Some(open(event.pointer("/d/state").and_then(Value::as_str))),
        _ => None,
    }
}

/// Notes a forwarded event; rebuilds the tray menu only when availability changed.
pub fn observe(app: &AppHandle, event: &Value) {
    let Some(available) = availability_from(event) else {
        return;
    };
    let state = app.state::<RecallAvailable>();
    if state.0.swap(available, Ordering::Relaxed) != available {
        crate::tray::refresh_menu(app);
    }
}

/// Opens the Recall panel when the table offers it (tray item and hotkey); otherwise does nothing.
pub fn open(app: &AppHandle) {
    if app.state::<RecallAvailable>().get() {
        let _ = crate::windows::open(app, "recall");
    }
}

#[cfg(test)]
#[path = "../test/recall.rs"]
mod tests;
