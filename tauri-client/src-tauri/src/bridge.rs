//! Rust → panel event feed. A panel is a cache of Rust's state (STATE-AND-RESILIENCE.md): it is
//! created when opened and destroyed when closed, so on open it asks for a **hydrate** — the latest
//! snapshot plus the bounded tail of events since — and then follows live `sync:event`s.
//!
//! The tail is bounded (so a long session cannot grow memory) and holds only events a panel needs
//! to rebuild itself; high-rate, only-the-present-matters frames (who is speaking, link stats) are
//! forwarded live but never retained.

use std::collections::VecDeque;
use std::sync::Mutex;

use rust_sync::{RecordingChange, ServerEvent};
use serde_json::{json, Value};

pub const SYNC_EVENT: &str = "sync:event";
const TAIL_LIMIT: usize = 500;

/// One forwarded event: `{ "t": frame type, "d": payload, "seq"?: number }`.
fn event(t: &str, d: Value) -> Value {
    json!({ "t": t, "d": d })
}

/// What a panel should see for a server event, and whether it is worth retaining.
pub fn panel_event(server_event: &ServerEvent) -> Option<(Value, bool)> {
    Some(match server_event {
        ServerEvent::Snapshot { data, .. } => (event("snapshot", data.clone()), true),
        ServerEvent::PresenceUpdate {
            user_id, online, ..
        } => (
            event(
                "presence.update",
                json!({ "userId": user_id, "online": online }),
            ),
            true,
        ),
        ServerEvent::AudioUpdate {
            user_id,
            in_voice,
            muted,
            status,
            ..
        } => (
            event(
                "audio.update",
                json!({ "userId": user_id, "inVoice": in_voice, "muted": muted, "status": status }),
            ),
            true,
        ),
        ServerEvent::SpeakingUpdate {
            user_id, speaking, ..
        } => (
            event(
                "speaking.update",
                json!({ "userId": user_id, "speaking": speaking }),
            ),
            false,
        ),
        ServerEvent::StatsUpdate { user_id, stats, .. } => (
            event("stats.update", json!({ "userId": user_id, "stats": stats })),
            false,
        ),
        ServerEvent::ChatMessage { seq, data, .. } => {
            (json!({ "t": "chat.message", "d": data, "seq": seq }), true)
        }
        ServerEvent::RecordingStatus {
            recording_id,
            status,
            started_at,
            processing,
            ..
        } => (
            event(
                "recording.status",
                json!({
                    "recordingId": recording_id,
                    "startedAt": started_at,
                    "processing": processing,
                    "status": match status {
                        RecordingChange::Started => "STARTED",
                        RecordingChange::Paused => "PAUSED",
                        RecordingChange::Resumed => "RESUMED",
                        RecordingChange::Stopped => "STOPPED",
                    },
                }),
            ),
            true,
        ),
        ServerEvent::RecordingState { recording, .. } => (
            event(
                "recording.state",
                json!({
                    "recording": recording.as_ref().map(|r| json!({
                        "recordingId": r.recording_id,
                        "capturing": r.capturing,
                        "startedAt": r.started_at,
                        "graceSeconds": r.grace_seconds,
                        "processing": r.processing,
                    })),
                }),
            ),
            true,
        ),
        ServerEvent::RosterChanged { .. } => (event("roster.changed", Value::Null), true),
        // Activity on another table is live only: a window opened later must not replay it into a count again.
        ServerEvent::Table { t, data } => (event(t, data.clone()), t != "table.activity"),
        _ => return None,
    })
}

#[derive(Default)]
struct Feed {
    snapshot: Option<Value>,
    tail: VecDeque<Value>,
}

#[derive(Default)]
pub struct PanelFeed(Mutex<Feed>);

impl PanelFeed {
    /// Records `value` if `retain`. A snapshot replaces everything before it, as it does on the wire.
    pub fn record(&self, value: &Value, retain: bool) {
        if !retain {
            return;
        }
        let mut feed = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if value.get("t").and_then(Value::as_str) == Some("snapshot") {
            feed.snapshot = Some(value.clone());
            feed.tail.clear();
            return;
        }
        if feed.tail.len() == TAIL_LIMIT {
            feed.tail.pop_front();
        }
        feed.tail.push_back(value.clone());
    }

    /// `{ snapshot, events }` — the snapshot (if any) then the events to apply after it, in order.
    pub fn hydrate(&self) -> Value {
        let feed = self.0.lock().unwrap_or_else(|e| e.into_inner());
        json!({ "snapshot": feed.snapshot, "events": feed.tail })
    }

    pub fn clear(&self) {
        let mut feed = self.0.lock().unwrap_or_else(|e| e.into_inner());
        feed.snapshot = None;
        feed.tail.clear();
    }
}

#[cfg(test)]
#[path = "../test/bridge.rs"]
mod tests;
