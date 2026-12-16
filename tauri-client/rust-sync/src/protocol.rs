//! The wire format — the Rust mirror of `backend/src/lib/realtime/protocol.ts` and
//! `docs/architecture/SYNC-PROTOCOL.md`. Versioned JSON text frames.

use serde::Deserialize;
use serde_json::{json, Value};
use thiserror::Error;

pub const PROTOCOL_VERSION: u32 = 1;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum ParseError {
    #[error("frame is not valid JSON: {0}")]
    Json(String),
    #[error("server speaks protocol version {0}; this client speaks {PROTOCOL_VERSION}")]
    Version(u32),
}

#[derive(Debug, Deserialize)]
struct RawFrame {
    v: u32,
    t: String,
    #[serde(default)]
    seq: Option<u64>,
    #[serde(default)]
    d: Value,
}

/// A recording transition, as announced to everyone in the campaign.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RecordingChange {
    Started,
    Paused,
    Resumed,
    Stopped,
}

/// The current state of an ongoing recording, from one viewer's point of view.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordingInfo {
    pub recording_id: String,
    /// `true` while capturing, `false` while paused.
    pub capturing: bool,
    /// This viewer has already heard the start cue for this recording (and it hasn't expired).
    pub acknowledged: bool,
    /// Epoch milliseconds (server clock) when the recording started, if the server said.
    pub started_at: Option<u64>,
    /// How long the DM may be away before any player can pause, resume or stop it (operator setting).
    pub grace_seconds: Option<u64>,
    /// Where the session's content is processed, as the server says: `local` or `offsite` (protocol 4).
    pub processing: Option<String>,
}

/// A decoded server → client frame. Campaign data the UI renders as-is (`Snapshot`, stats) stays
/// as JSON so the panels can evolve without this crate changing in lock-step.
#[derive(Debug, Clone, PartialEq)]
pub enum ServerEvent {
    AuthOk {
        user_id: String,
    },
    /// The session is gone (revoked remotely, or aged out). The client must sign in again.
    AuthRevoked {
        code: String,
    },
    Error {
        code: String,
        message: String,
    },
    Snapshot {
        campaign_id: String,
        /// Names the event stream `seq` belongs to; sent back on resume (see SYNC-PROTOCOL.md).
        epoch: String,
        seq: u64,
        data: Value,
    },
    Resumed {
        campaign_id: String,
        epoch: String,
        seq: u64,
        replayed: u64,
    },
    PresenceUpdate {
        campaign_id: String,
        user_id: String,
        online: bool,
    },
    AudioUpdate {
        campaign_id: String,
        user_id: String,
        in_voice: bool,
        muted: bool,
        /// `"online"`, `"away"`, `"offline"`; empty from a server that predates status.
        status: String,
    },
    SpeakingUpdate {
        campaign_id: String,
        user_id: String,
        speaking: bool,
    },
    StatsUpdate {
        campaign_id: String,
        user_id: String,
        stats: Value,
    },
    ChatMessage {
        campaign_id: String,
        seq: u64,
        data: Value,
    },
    /// The recording changed: STARTED, PAUSED, RESUMED or STOPPED. Each client plays its own
    /// local cue in response.
    RecordingStatus {
        campaign_id: String,
        recording_id: String,
        status: RecordingChange,
        started_at: Option<u64>,
        /// `local` or `offsite`: where this session's content is processed (protocol 4); `None` from an older server.
        processing: Option<String>,
    },
    /// The *current* recording state, sent after every snapshot or replay (so a client that joined
    /// or rejoined mid-recording learns it). `None` means not recording.
    RecordingState {
        campaign_id: String,
        recording: Option<RecordingInfo>,
    },
    RosterChanged {
        campaign_id: String,
    },
    /// A table-feature frame (whispers, handouts, loot, soundboard, parties, notifications — see
    /// [`is_table_frame`]). The panels render these as-is, so the payload stays JSON and the type
    /// is the frame's own name; adding a field server-side needs no change here.
    Table {
        t: String,
        data: Value,
    },
    /// A type this client doesn't know. Ignored, not an error: newer servers may add frames.
    Unknown {
        t: String,
    },
}

fn text(value: &Value, key: &str) -> String {
    value
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string()
}

fn flag(value: &Value, key: &str) -> bool {
    value.get(key).and_then(Value::as_bool).unwrap_or(false)
}

fn recording_status(d: &Value, status: RecordingChange) -> ServerEvent {
    ServerEvent::RecordingStatus {
        campaign_id: text(d, "campaignId"),
        recording_id: text(d, "recordingId"),
        status,
        started_at: d.get("startedAt").and_then(Value::as_u64),
        processing: d
            .get("processing")
            .and_then(Value::as_str)
            .map(str::to_string),
    }
}

fn number(value: &Value, key: &str) -> u64 {
    value.get(key).and_then(Value::as_u64).unwrap_or(0)
}

/// Server → client frames of the table features (docs/architecture/TABLE-FEATURES.md).
pub fn is_table_frame(t: &str) -> bool {
    matches!(
        t,
        "chat.whisper"
            | "chat.whispers"
            | "handout.shown"
            | "handout.removed"
            | "notification"
            | "sound.play"
            | "sound.stop"
            | "sound.volume"
            | "sound.state"
            | "scene.started"
            | "scene.stopped"
            | "party.state"
            | "roster.update"
            | "campaign.updated"
            | "join.request"
            | "join.decided"
            | "sound.prefs"
            | "player.muteRequested"
            | "table.activity"
            // Recall's state and lore imports (0.8.0, protocol 6 rows 3 and 5): sent to the DM only.
            | "recall.state"
            | "lore.state"
            // Declared in 0.9.0 (protocol 7): the campaign timer (0.9.2) and whether an AI helper is connected (0.9.4).
            | "timer.state"
            | "bridge.state"
            // Nobody left connected after the game (0.8.1).
            | "table.rules"
            | "table.hangup"
            | "recording.auto"
    ) || t.starts_with("loot.")
}

/// Client → server frames the DM and players send for the table features, relayed untouched from
/// the panels. Only known commands pass, so a panel bug can't put arbitrary frames on the socket.
pub fn is_table_command(t: &str) -> bool {
    matches!(
        t,
        "sound.play"
            | "sound.stop"
            | "scene.start"
            | "scene.stop"
            | "sound.volume"
            | "party.create"
            | "party.rename"
            | "party.delete"
            | "party.move"
            | "party.reset"
            | "party.aside"
            | "player.mute"
    )
}

/// A table command, as a wire frame. `None` if `t` is not a known command.
pub fn command_frame(t: &str, data: Value) -> Option<String> {
    is_table_command(t).then(|| frame(t, data))
}

/// A whisper: a chat message addressed to one member.
pub fn whisper_frame(campaign_id: &str, to: &str, text: &str) -> String {
    frame(
        "chat.message",
        json!({ "campaignId": campaign_id, "text": text, "to": to }),
    )
}

/// Decodes one text frame. Returns the event and the frame's `seq`, if it carried one.
pub fn parse_server_frame(raw: &str) -> Result<(ServerEvent, Option<u64>), ParseError> {
    let frame: RawFrame =
        serde_json::from_str(raw).map_err(|err| ParseError::Json(err.to_string()))?;
    if frame.v != PROTOCOL_VERSION {
        return Err(ParseError::Version(frame.v));
    }
    let d = &frame.d;
    let campaign_id = || text(d, "campaignId");

    let event = match frame.t.as_str() {
        "auth.ok" => ServerEvent::AuthOk {
            user_id: text(d, "userId"),
        },
        "auth.revoked" => ServerEvent::AuthRevoked {
            code: text(d, "code"),
        },
        "error" => ServerEvent::Error {
            code: text(d, "code"),
            message: text(d, "message"),
        },
        "snapshot" => ServerEvent::Snapshot {
            campaign_id: campaign_id(),
            epoch: text(d, "epoch"),
            seq: number(d, "seq"),
            data: d.clone(),
        },
        "resumed" => ServerEvent::Resumed {
            campaign_id: campaign_id(),
            epoch: text(d, "epoch"),
            seq: number(d, "seq"),
            replayed: number(d, "replayed"),
        },
        "presence.update" => ServerEvent::PresenceUpdate {
            campaign_id: campaign_id(),
            user_id: text(d, "userId"),
            online: flag(d, "online"),
        },
        "audio.update" => ServerEvent::AudioUpdate {
            campaign_id: campaign_id(),
            user_id: text(d, "userId"),
            in_voice: flag(d, "inVoice"),
            muted: flag(d, "muted"),
            status: d
                .get("status")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
        },
        "speaking.update" => ServerEvent::SpeakingUpdate {
            campaign_id: campaign_id(),
            user_id: text(d, "userId"),
            speaking: flag(d, "speaking"),
        },
        "stats.update" => ServerEvent::StatsUpdate {
            campaign_id: campaign_id(),
            user_id: text(d, "userId"),
            stats: d.get("stats").cloned().unwrap_or(Value::Null),
        },
        "chat.message" => ServerEvent::ChatMessage {
            campaign_id: campaign_id(),
            seq: frame.seq.unwrap_or(0),
            data: d.clone(),
        },
        "recording.status" => match text(d, "status").as_str() {
            "STARTED" => recording_status(d, RecordingChange::Started),
            "PAUSED" => recording_status(d, RecordingChange::Paused),
            "RESUMED" => recording_status(d, RecordingChange::Resumed),
            "STOPPED" => recording_status(d, RecordingChange::Stopped),
            other => ServerEvent::Unknown {
                t: format!("recording.status/{other}"),
            },
        },
        "recording.state" => ServerEvent::RecordingState {
            campaign_id: campaign_id(),
            recording: d
                .get("recording")
                .and_then(Value::as_object)
                .map(|r| RecordingInfo {
                    recording_id: r
                        .get("recordingId")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                    capturing: r.get("status").and_then(Value::as_str) != Some("PAUSED"),
                    acknowledged: r
                        .get("acknowledged")
                        .and_then(Value::as_bool)
                        .unwrap_or(false),
                    started_at: r.get("startedAt").and_then(Value::as_u64),
                    grace_seconds: r.get("graceSeconds").and_then(Value::as_u64),
                    processing: r
                        .get("processing")
                        .and_then(Value::as_str)
                        .map(str::to_string),
                }),
        },
        "roster.changed" => ServerEvent::RosterChanged {
            campaign_id: campaign_id(),
        },
        other if is_table_frame(other) => ServerEvent::Table {
            t: other.to_string(),
            data: d.clone(),
        },
        other => ServerEvent::Unknown {
            t: other.to_string(),
        },
    };
    Ok((event, frame.seq))
}

// ---- client → server frames ----

fn frame(t: &str, d: Value) -> String {
    json!({ "v": PROTOCOL_VERSION, "t": t, "d": d }).to_string()
}

/// `app_protocol` is the desktop app's wire-protocol integer (the same number it sends as `x-vtt-protocol`
/// on REST). The server answers a mismatch with an `update_required` error; leaving it out is accepted.
pub fn auth_frame(token: &str, app_protocol: Option<u32>) -> String {
    let mut d = json!({ "token": token });
    if let Some(protocol) = app_protocol {
        d["protocol"] = json!(protocol);
    }
    frame("auth", d)
}

/// `cursor` is `(epoch, last_seq)`: the last replayable event this client saw and the event stream
/// it belongs to. `None` asks for a snapshot. A sequence number alone is not enough — it means
/// nothing once the server's stream has been restarted — so the two always travel together.
pub fn resume_frame(campaign_id: &str, cursor: Option<(&str, u64)>) -> String {
    match cursor {
        Some((epoch, seq)) => frame(
            "resume",
            json!({ "campaignId": campaign_id, "lastSeq": seq, "epoch": epoch }),
        ),
        None => frame("resume", json!({ "campaignId": campaign_id })),
    }
}

/// `status` is the player's own status: `"online"`, `"away"` or `"offline"`.
pub fn audio_state_frame(campaign_id: &str, in_voice: bool, muted: bool, status: &str) -> String {
    frame(
        "audio.state",
        json!({ "campaignId": campaign_id, "inVoice": in_voice, "muted": muted, "status": status }),
    )
}

/// The DM's "End Session".
pub fn hang_up_frame(campaign_id: &str) -> String {
    frame("table.hangup", json!({ "campaignId": campaign_id }))
}

pub fn speaking_frame(campaign_id: &str, speaking: bool) -> String {
    frame(
        "speaking.set",
        json!({ "campaignId": campaign_id, "speaking": speaking }),
    )
}

pub fn stats_frame(campaign_id: &str, rtt_ms: f64, jitter_ms: f64, packet_loss_pct: f64) -> String {
    frame(
        "stats.report",
        json!({
            "campaignId": campaign_id,
            "rttMs": rtt_ms,
            "jitterMs": jitter_ms,
            "packetLossPct": packet_loss_pct,
        }),
    )
}

/// "I have heard the start cue for this recording" — sent once the cue has finished playing.
pub fn recording_ack_frame(campaign_id: &str, recording_id: &str) -> String {
    frame(
        "recording.ack",
        json!({ "campaignId": campaign_id, "recordingId": recording_id }),
    )
}

/// A public chat line. `kind` (`say`, `do`, `ooc`; absent means plain `chat`) and `lang` (only on
/// `say`) are optional and sent only when set. The server validates both; the client never parses
/// commands here (CHAT-COMMANDS.md).
pub fn chat_frame(
    campaign_id: &str,
    text: &str,
    kind: Option<&str>,
    lang: Option<&str>,
    speaker: Option<&str>,
) -> String {
    let mut data = json!({ "campaignId": campaign_id, "text": text });
    if let Some(kind) = kind.filter(|k| !k.is_empty()) {
        data["kind"] = json!(kind);
    }
    if let Some(lang) = lang.filter(|l| !l.is_empty()) {
        data["lang"] = json!(lang);
    }
    // The DM speaking as a character (`/npc`); the server accepts it only from the DM.
    if let Some(speaker) = speaker.filter(|s| !s.is_empty()) {
        data["speaker"] = json!(speaker);
    }
    frame("chat.message", data)
}

#[cfg(test)]
#[path = "../test/protocol.rs"]
mod tests;
