//! Feeds `idle_rules.rs` with what happens and carries out what it decides: the warning sound, notifications, the
//! window and tray, going Offline, and what the panels show. All of it runs in Rust, so it works with every window
//! closed. The server's part (the recording rules, the clean-up on stop) is in the backend.

use std::collections::HashSet;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rust_sync::{RecordingChange, ServerEvent};
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager};

use crate::idle_rules::{Action, IdleRules, Notices, Reason, Recording, TableRules};
use crate::status::Status;

/// Panels listen to this for the countdown and the two offers.
pub const NOTICES_EVENT: &str = "table:notices";
const IDLE_TICK: Duration = Duration::from_secs(5);
const COUNTDOWN_TICK: Duration = Duration::from_secs(1);

#[derive(Default)]
struct Inner {
    rules: IdleRules,
    /// Who the server says is speaking, anywhere at the table.
    table_speaking: HashSet<String>,
    /// Who the voice room says is speaking.
    room_speaking: HashSet<String>,
    published: Notices,
    /// What the tray menu was last built for: DM, in voice, a recording just stopped.
    menu: (bool, bool, bool),
}

#[derive(Default)]
pub struct TableWatch(Mutex<Inner>);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WarningPayload {
    reason: Reason,
    deadline_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoticesPayload {
    warning: Option<WarningPayload>,
    offer_hang_up: bool,
    after_recording: bool,
    offer_resume: bool,
}

impl From<Notices> for NoticesPayload {
    fn from(n: Notices) -> Self {
        Self {
            warning: n.warning.map(|w| WarningPayload {
                reason: w.reason,
                deadline_ms: w.deadline * 1000,
            }),
            offer_hang_up: n.offer_hang_up,
            after_recording: n.after_recording,
            offer_resume: n.offer_resume,
        }
    }
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Brings the model up to date with the app, applies one event to it, and acts on what it says.
fn feed(app: &AppHandle, event: impl FnOnce(&mut Inner, u64)) {
    // Read the app first, so no other lock is held while the model's is.
    let (in_voice, others) = {
        let client = app.state::<rust_livekit::SharedClient>();
        let client = client.lock().unwrap_or_else(|e| e.into_inner());
        let state = client.as_ref().map(|c| c.connection_state());
        (
            client.is_some(),
            // Unknown while rejoining.
            state
                .filter(|s| s.connected)
                .map(|s| s.participant_identities.len()),
        )
    };
    let away = crate::status_commands::automatically_away(app);
    let dm = crate::soundboard::is_dm(app);
    let now = now_secs();

    let (actions, changed, menu_stale) = {
        let watch = app.state::<TableWatch>();
        let mut inner = watch.0.lock().unwrap_or_else(|e| e.into_inner());
        inner.rules.set_dm(dm);
        inner.rules.set_in_voice(in_voice, now);
        match others {
            Some(others) => inner.rules.set_others(others, now),
            // Out of the room, so its last speaker list is stale: someone cut off mid-word is not still talking.
            None if !inner.room_speaking.is_empty() => {
                inner.room_speaking.clear();
                let any = !inner.table_speaking.is_empty();
                inner.rules.set_speaking(any, now);
                inner.rules.set_self_speaking(false, now);
            }
            None => {}
        }
        inner.rules.set_automatic_away(away, now);
        event(&mut inner, now);
        let actions = inner.rules.tick(now);
        let notices = inner.rules.notices();
        let changed = (notices != inner.published).then_some(notices);
        inner.published = notices;
        // A DM swap, leaving voice or a stop changes the menu, and nothing else rebuilds it then.
        let menu = (dm, in_voice, inner.rules.recording_stopped());
        let menu_stale = inner.menu != menu;
        inner.menu = menu;
        (actions, changed, menu_stale)
    };
    for action in actions {
        carry_out(app, action);
    }
    if let Some(notices) = changed {
        let _ = app.emit(NOTICES_EVENT, NoticesPayload::from(notices));
    }
    if changed.is_some() || menu_stale {
        crate::tray::refresh_menu(app);
    }
}

fn carry_out(app: &AppHandle, action: Action) {
    match action {
        Action::Warn(warning) => {
            rust_livekit::cue::play_cue(rust_livekit::cue::Cue::StillThere);
            let body = match warning.reason {
                Reason::DmHangUp => "The DM ended the session.",
                Reason::Alone => "You are the only one here.",
                Reason::Away => "You have been away for a while.",
                Reason::Quiet | Reason::QuietAfterStop => "Nobody has spoken for a while.",
                Reason::StillThere => "You have been connected for a long time.",
            };
            notify(
                app,
                "Still there?",
                &format!("{body} You go offline in a minute unless you stay."),
            );
            if let Err(err) = crate::windows::open_main(app) {
                eprintln!("[src-tauri] could not open the window for the warning: {err}");
            }
        }
        Action::HangUp => go_offline(app, "You are offline. Go online to rejoin voice.", None),
        Action::OfferHangUp => {
            if !window_visible(app) {
                notify(
                    app,
                    "Session over",
                    "Remember to hang up when you are done.",
                );
            }
        }
        Action::OfferResume => {
            if !window_visible(app) {
                notify(
                    app,
                    "The recording is still paused",
                    "Resume it from the tray or the main window.",
                );
            }
        }
    }
}

fn window_visible(app: &AppHandle) -> bool {
    app.get_webview_window(crate::windows::MAIN_LABEL)
        .is_some_and(|w| w.is_visible().unwrap_or(false))
}

fn notify(app: &AppHandle, title: &str, body: &str) {
    use tauri_plugin_notification::NotificationExt;
    if let Err(err) = app.notification().builder().title(title).body(body).show() {
        eprintln!("[src-tauri] could not show a notification: {err}");
    }
}

fn go_offline(app: &AppHandle, why: &'static str, notice_ttl: Option<std::time::Duration>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(err) = crate::status_commands::apply_status(&app, Status::Offline, false).await {
            eprintln!("[src-tauri] could not go offline: {err}");
            return;
        }
        notify(&app, "VTT Chat", why);
        if let Some(ttl) = notice_ttl {
            crate::status_commands::show_voice_problem(&app, why.to_string(), Some(ttl));
        }
        feed(&app, |_, _| {});
    });
}

/// The voice client left because the computer slept too long.
pub fn slept(app: &AppHandle) {
    go_offline(
        app,
        "Your computer was asleep for a while, so you are offline. Go online to rejoin voice.",
        None,
    );
}

/// The voice client gave up: the network stayed down too long to keep rejoining. A short notice, gone by itself. When
/// the server itself is what went, the player is put back once it returns.
pub fn network_lost(app: &AppHandle) {
    let before = crate::status_commands::current(app);
    if before == Status::Offline {
        return;
    }
    let why = if crate::session::server_up(app) {
        "Voice lost its connection and could not get back, so you are offline. Go online to rejoin."
    } else {
        "The server can't be reached, so voice has stopped. If it is back within 10 minutes you will be put back."
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(err) = crate::status_commands::apply_status(&app, Status::Offline, false).await {
            eprintln!("[src-tauri] could not go offline: {err}");
            return;
        }
        crate::status_commands::voice_lost(&app, before);
        notify(&app, "VTT Chat", why);
        crate::status_commands::show_voice_problem(
            &app,
            why.to_string(),
            Some(std::time::Duration::from_secs(20)),
        );
        feed(&app, |_, _| {});
    });
}

fn speaking_changed(app: &AppHandle, change: impl FnOnce(&mut Inner)) {
    let me = crate::attention::self_id(app);
    feed(app, |inner, now| {
        change(inner);
        let any = !inner.table_speaking.is_empty() || !inner.room_speaking.is_empty();
        let mine = inner.table_speaking.contains(&me) || inner.room_speaking.contains(&me);
        inner.rules.set_speaking(any, now);
        inner.rules.set_self_speaking(mine, now);
    });
}

/// The voice room's current speakers.
pub fn room_speakers(app: &AppHandle, identities: &[String]) {
    speaking_changed(app, |inner| {
        inner.room_speaking = identities.iter().cloned().collect();
    });
}

/// A pause or stop the server made by itself, in words for the DM.
pub fn auto_recording_words(data: &Value) -> (&'static str, &'static str) {
    let title = match data.get("event").and_then(Value::as_str) {
        Some("PAUSED") => "Recording paused",
        _ => "Recording stopped",
    };
    let why = match data.get("reason").and_then(Value::as_str) {
        Some("quiet") => "Nobody had spoken for a while.",
        Some("paused-too-long") => "It had been paused for a long time.",
        Some("too-long") => "It had been running for a very long time.",
        _ => "The server did this by itself.",
    };
    (title, why)
}

pub fn on_server_event(app: &AppHandle, event: &ServerEvent) {
    match event {
        ServerEvent::Snapshot { .. } => speaking_changed(app, |i| i.table_speaking.clear()),
        ServerEvent::SpeakingUpdate {
            user_id, speaking, ..
        } => speaking_changed(app, |inner| {
            if *speaking {
                inner.table_speaking.insert(user_id.clone());
            } else {
                inner.table_speaking.remove(user_id);
            }
        }),
        // Someone who drops mid-word sends no "stopped speaking".
        ServerEvent::PresenceUpdate {
            user_id,
            online: false,
            ..
        } => speaking_changed(app, |i| {
            i.table_speaking.remove(user_id);
        }),
        ServerEvent::RecordingState { recording, .. } => {
            let recording = match recording {
                None => Recording::None,
                Some(info) if info.capturing => Recording::Capturing,
                Some(_) => Recording::Paused,
            };
            feed(app, |i, now| i.rules.set_recording(recording, now));
        }
        ServerEvent::RecordingStatus { status, .. } => {
            let recording = match status {
                RecordingChange::Started | RecordingChange::Resumed => Recording::Capturing,
                RecordingChange::Paused => Recording::Paused,
                RecordingChange::Stopped => Recording::None,
            };
            feed(app, |i, now| i.rules.set_recording(recording, now));
            if recording == Recording::None {
                end_character_voice(app);
            }
        }
        ServerEvent::Table { t, data } => match t.as_str() {
            "table.rules" => {
                let rules = data
                    .get("rules")
                    .and_then(|r| serde_json::from_value::<TableRules>(r.clone()).ok());
                feed(app, |i, _| i.rules.set_rules(rules));
            }
            "table.hangup" => {
                if let Some(seconds) = data.get("seconds").and_then(Value::as_u64) {
                    feed(app, |i, now| i.rules.dm_hang_up(seconds, now));
                }
            }
            "recording.auto" => {
                let (title, why) = auto_recording_words(data);
                notify(app, title, why);
            }
            _ => feed(app, |_, _| {}),
        },
        _ => {}
    }
}

/// The DM's voice returns to normal when a recording stops, so the after-game chat is in their own voice.
fn end_character_voice(app: &AppHandle) {
    if !crate::soundboard::is_dm(app) || crate::commands::voice_effect_get(app.clone()) == "normal"
    {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(err) = crate::commands::voice_effect_set(app, "normal".into()).await {
            eprintln!("[src-tauri] could not end the character voice: {err}");
        }
    });
}

/// Signed out, or signing in to another table: that table's timings no longer apply.
pub fn reset(app: &AppHandle) {
    {
        let watch = app.state::<TableWatch>();
        let mut inner = watch.0.lock().unwrap_or_else(|e| e.into_inner());
        inner.table_speaking.clear();
        inner.rules.set_rules(None);
        inner.rules.set_in_voice(false, now_secs());
        inner.rules.set_recording(Recording::None, now_secs());
    }
    feed(app, |_, _| {});
}

/// Whether a recording has stopped since this person joined voice, which is when the DM can end the session.
pub fn session_stopped(app: &AppHandle) -> bool {
    app.state::<TableWatch>()
        .0
        .lock()
        .unwrap()
        .rules
        .recording_stopped()
}

/// Whether a countdown is running.
pub fn warned(app: &AppHandle) -> bool {
    app.state::<TableWatch>()
        .0
        .lock()
        .unwrap()
        .published
        .warning
        .is_some()
}

pub fn stay(app: &AppHandle) {
    feed(app, |i, now| i.rules.stay(now));
}

/// The DM's "End Session": asks the table to hang up, then hangs the DM up. Nothing happens if it cannot be sent.
pub fn end_session(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<crate::session::SessionState>();
    crate::session::send_for_campaign(&state, |campaign| Some(rust_sync::hang_up_frame(campaign)))?;
    crate::status_commands::apply_from_menu(app, Status::Offline);
    Ok(())
}

/// Start, pause, resume or stop from the tray. A refusal is said aloud: the tray has nowhere to show it.
pub fn record(app: &AppHandle, action: &'static str) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let result =
            crate::account_commands::recording_control(app.state(), action.to_string()).await;
        if let Err(err) = result {
            eprintln!("[src-tauri] could not {action} the recording: {err:?}");
            notify(
                &app,
                "VTT Chat",
                &format!("Could not {action} the recording. Open the main window to see why."),
            );
        }
    });
}

/// Wakes every few seconds, and every second while counting down.
pub fn start(app: &AppHandle) {
    let app = app.clone();
    std::thread::Builder::new()
        .name("table-watch".into())
        .spawn(move || loop {
            std::thread::sleep(if warned(&app) {
                COUNTDOWN_TICK
            } else {
                IDLE_TICK
            });
            feed(&app, |_, _| {});
        })
        .ok();
}

#[tauri::command]
pub fn table_notices_get(app: AppHandle) -> NoticesPayload {
    app.state::<TableWatch>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .published
        .into()
}

#[tauri::command]
pub fn table_stay(app: AppHandle) {
    stay(&app);
}

/// "Not yet" to resuming a paused recording.
#[tauri::command]
pub fn table_dismiss_resume(app: AppHandle) {
    feed(&app, |i, now| i.rules.dismiss_resume(now));
}

#[tauri::command]
pub fn table_end_session(app: AppHandle) -> Result<(), String> {
    end_session(&app)
}
