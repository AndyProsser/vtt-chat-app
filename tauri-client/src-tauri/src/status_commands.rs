//! Carries out status changes (see `status.rs` for the rules): joins or leaves voice, closes or opens the
//! microphone, tells the panels and the tray, and (later) the other players.

use std::sync::Mutex;

use rust_livekit::SharedClient;
use tauri::{AppHandle, Emitter, Manager};

use crate::mic_gate::MicGate;
use crate::status::{Context, Effect, Restore, Status, StatusModel};

/// Panels listen to this for the current status (`"online" | "away" | "offline"`).
pub const STATUS_EVENT: &str = "status:changed";
/// Carries the reason voice did not connect (or null once it is gone). Only this machine hears it: the server is told
/// nothing, so the table never sees a failed attempt.
pub const VOICE_PROBLEM_EVENT: &str = "status:voice-problem";
/// The player pressed unmute (hotkey) while not in voice: the main window should offer to join.
pub const OFFER_CONNECT_EVENT: &str = "status:offer-connect";

#[derive(Default)]
pub struct StatusState(pub Mutex<StatusModel>);

fn context(app: &AppHandle) -> Context {
    Context {
        user_muted: app.state::<MicGate>().user_muted(),
        in_voice: app
            .state::<SharedClient>()
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .is_some(),
    }
}

/// Whether the player is Away because the app noticed they were gone.
pub fn automatically_away(app: &AppHandle) -> bool {
    app.state::<StatusState>()
        .0
        .lock()
        .unwrap()
        .automatic_away()
}

pub fn current(app: &AppHandle) -> Status {
    app.state::<StatusState>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .status()
}

/// A voice join is under way. Until it succeeds the status is not announced to the panels or the table, and the tray
/// says "Connecting…": behind a firewall that blocks voice the join fails, and no one should have seen "Online" first.
const VOICE_JOIN_LIMIT: std::time::Duration = std::time::Duration::from_secs(25);

static CONNECTING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

static VOICE_PROBLEM: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);

/// Why the last voice join failed, until the next attempt or the player dismisses it.
pub fn voice_problem() -> Option<String> {
    VOICE_PROBLEM
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
}

fn set_voice_problem(app: &AppHandle, problem: Option<String>) {
    *VOICE_PROBLEM.lock().unwrap_or_else(|e| e.into_inner()) = problem.clone();
    let _ = app.emit(VOICE_PROBLEM_EVENT, problem);
    crate::tray::refresh_menu(app);
}

/// Shows `problem` to this player, and takes it down by itself after `ttl` (if it is still the one showing).
pub fn show_voice_problem(app: &AppHandle, problem: String, ttl: Option<std::time::Duration>) {
    set_voice_problem(app, Some(problem.clone()));
    if let Some(ttl) = ttl {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(ttl).await;
            if voice_problem().as_deref() == Some(problem.as_str()) {
                set_voice_problem(&app, None);
            }
        });
    }
}

#[tauri::command]
pub fn status_voice_problem() -> Option<String> {
    voice_problem()
}

#[tauri::command]
pub fn status_voice_problem_dismiss(app: AppHandle) {
    set_voice_problem(&app, None);
}

pub fn connecting() -> bool {
    CONNECTING.load(std::sync::atomic::Ordering::Relaxed)
}

static RESTORE: std::sync::Mutex<Restore> = std::sync::Mutex::new(Restore::new());

fn restore() -> std::sync::MutexGuard<'static, Restore> {
    RESTORE.lock().unwrap_or_else(|e| e.into_inner())
}

/// Call after voice has given up and the player has been put Offline, with the status they had before.
pub fn voice_lost(app: &AppHandle, before: Status) {
    restore().voice_lost(
        before,
        crate::session::server_up(app),
        std::time::SystemTime::now(),
    );
}

/// A new or ended session: a status remembered at one table must never open the microphone at another.
pub fn forget_restore() {
    restore().chose();
}

/// The server is back: rejoin if the outage was what took the player out.
pub fn server_back(app: &AppHandle) {
    let status = restore().server_back(std::time::SystemTime::now());
    if let Some(status) = status {
        apply_from_menu(app, status);
    }
}

fn announce(app: &AppHandle) {
    let _ = app.emit(STATUS_EVENT, current(app));
    // The icon shows the status, and so does `--status`. This also rebuilds the menu.
    crate::session::refresh_tray(app);
    // Everyone at the table sees the status, so tell the server too.
    crate::session::announce_voice_state(app, None);
}

/// Changes status and makes voice and the microphone follow. `automatic` marks an Away chosen by the
/// idle timer or the screen lock. A failed voice join puts the status back to Offline.
pub async fn apply_status(app: &AppHandle, target: Status, automatic: bool) -> Result<(), String> {
    restore().chose();
    if crate::status::releases_talk(target) {
        crate::hotkeys::release_push_to_talk(app);
    }
    let effects = {
        let ctx = context(app);
        app.state::<StatusState>()
            .0
            .lock()
            .unwrap()
            .set(target, ctx, automatic)
    };
    let joining = effects.contains(&Effect::ConnectVoice);
    if joining {
        if voice_problem().is_some() {
            set_voice_problem(app, None);
        }
        CONNECTING.store(true, std::sync::atomic::Ordering::Relaxed);
        crate::tray::refresh_menu(app);
    } else {
        announce(app);
    }
    let result = run(app, effects).await;
    if joining {
        CONNECTING.store(false, std::sync::atomic::Ordering::Relaxed);
        // Joined: now say so. Failed: `run` has put the status back to Offline and said so already.
        if result.is_ok() {
            announce(app);
        }
    }
    result
}

async fn run(app: &AppHandle, effects: Vec<Effect>) -> Result<(), String> {
    for effect in effects {
        let result = match effect {
            // A firewall that drops voice can leave the join waiting a long time: give up and say why.
            Effect::ConnectVoice => tokio::time::timeout(
                VOICE_JOIN_LIMIT,
                crate::commands::voice_connect(app.clone(), app.state()),
            )
            .await
            .unwrap_or_else(|_| {
                Err("Voice did not connect. A firewall or network that blocks voice (UDP and port 7881) is the usual cause; chat still works.".to_string())
            }),
            Effect::DisconnectVoice => {
                crate::commands::livekit_disconnect(app.clone(), app.state()).await
            }
            Effect::SetMuted(muted) => {
                crate::hotkeys::apply_microphone_mute(app, muted);
                Ok(())
            }
        };
        if let Err(err) = result {
            if effect == Effect::ConnectVoice {
                // Could not join: do not claim to be online, and tell this player (only) why.
                set_voice_problem(app, Some(err.clone()));
                *app.state::<StatusState>()
                    .0
                    .lock()
                    .unwrap_or_else(|e| e.into_inner()) = StatusModel::default();
                announce(app);
            }
            return Err(err);
        }
    }
    Ok(())
}

/// Called whenever the player unmutes. While Away that is "I'm back": the status turns Online.
pub fn on_unmute(app: &AppHandle) {
    let changed = app
        .state::<StatusState>()
        .0
        .lock()
        .unwrap()
        .unmute()
        .is_some();
    if changed {
        announce(app);
    }
}

/// Idle ended or the screen unlocked: an automatic Away ends by itself.
pub async fn on_activity(app: &AppHandle) {
    let effects = {
        let ctx = context(app);
        app.state::<StatusState>()
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .activity(ctx)
    };
    if !effects.is_empty() {
        announce(app);
        let _ = run(app, effects).await;
    }
}

/// Signed out or session ended: voice is already gone, so the status is simply Offline again.
pub fn reset(app: &AppHandle) {
    forget_restore();
    *app.state::<StatusState>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = StatusModel::default();
    announce(app);
}

#[tauri::command]
pub fn status_get(app: AppHandle) -> Status {
    current(&app)
}

#[tauri::command]
pub async fn status_set(app: AppHandle, status: Status) -> Result<(), String> {
    apply_status(&app, status, false).await
}

/// The tray's status items: runs on the async runtime because joining voice is a network call.
pub fn apply_from_menu(app: &AppHandle, status: Status) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(err) = apply_status(&app, status, false).await {
            eprintln!("[src-tauri] status change failed: {err}");
            let _ = app.emit(
                crate::account_commands::ACCOUNT_ERROR_EVENT,
                serde_json::json!({"code":"voice","message":err}),
            );
        }
    });
}
