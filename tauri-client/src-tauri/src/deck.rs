//! The Stream Deck actions that are not hotkeys (0.9.1): recording, sounds and two panels; and (0.9.2) the status. [`plan`] decides what a
//! press does from what the app knows, and [`run`] does it. A press that does not apply (a player pressing Record,
//! Pause with nothing recording) does nothing. None of them opens the main window except `open-chat`, whose job it is.

use tauri::{AppHandle, Manager};

use crate::recording::Indicator;
use crate::status::Status;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DeckAction {
    ToggleRecordingPause,
    ToggleRecording,
    ToggleSoundboard,
    StopSounds,
    ToggleHandouts,
    ToggleLoot,
    ToggleAway,
    ToggleOffline,
    OpenChat,
}

pub const ALL: [DeckAction; 9] = [
    DeckAction::ToggleRecordingPause,
    DeckAction::ToggleRecording,
    DeckAction::ToggleSoundboard,
    DeckAction::StopSounds,
    DeckAction::ToggleHandouts,
    DeckAction::ToggleLoot,
    DeckAction::ToggleAway,
    DeckAction::ToggleOffline,
    DeckAction::OpenChat,
];

impl DeckAction {
    pub fn name(self) -> &'static str {
        match self {
            Self::ToggleRecordingPause => "toggle-recording-pause",
            Self::ToggleRecording => "toggle-recording",
            Self::ToggleSoundboard => "toggle-soundboard",
            Self::StopSounds => "stop-sounds",
            Self::ToggleHandouts => "toggle-handouts",
            Self::ToggleLoot => "toggle-loot",
            Self::ToggleAway => "toggle-away",
            Self::ToggleOffline => "toggle-offline",
            Self::OpenChat => "open-chat",
        }
    }

    pub fn from_name(name: &str) -> Option<Self> {
        ALL.into_iter().find(|a| a.name() == name)
    }
}

/// What the app knows at the moment of the press.
#[derive(Clone, Copy, Debug)]
pub struct Ctx {
    pub connected: bool,
    pub dm: bool,
    pub in_voice: bool,
    pub indicator: Indicator,
    pub status: Status,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Step {
    Nothing,
    /// An action for the server's recording endpoint.
    Record(&'static str),
    /// Open this panel window, or close it if it is open.
    Panel(&'static str),
    StopSounds,
    /// Move to this status, exactly as the tray's Status submenu does.
    SetStatus(Status),
    /// Bring the main window (the chat) forward, creating it if it is closed. The one deck action that does.
    OpenChat,
}

pub fn plan(action: DeckAction, ctx: Ctx) -> Step {
    match (action, ctx.status) {
        (DeckAction::OpenChat, _) => return Step::OpenChat,
        // Away is a state of being in voice: nothing to toggle when Offline.
        (DeckAction::ToggleAway, Status::Online) if ctx.connected => {
            return Step::SetStatus(Status::Away)
        }
        (DeckAction::ToggleAway, Status::Away) if ctx.connected => {
            return Step::SetStatus(Status::Online)
        }
        (DeckAction::ToggleAway, _) => return Step::Nothing,
        // Hanging up works from anywhere; joining needs the table connection, as in the tray.
        (DeckAction::ToggleOffline, Status::Offline) if ctx.connected => {
            return Step::SetStatus(Status::Online)
        }
        (DeckAction::ToggleOffline, Status::Offline) => return Step::Nothing,
        (DeckAction::ToggleOffline, _) => return Step::SetStatus(Status::Offline),
        _ => {}
    }
    if !ctx.connected {
        return Step::Nothing;
    }
    match (action, ctx.indicator) {
        (DeckAction::ToggleHandouts, _) => Step::Panel("handouts"),
        (DeckAction::ToggleLoot, _) => Step::Panel("inventory"),
        _ if !ctx.dm => Step::Nothing,
        (DeckAction::ToggleSoundboard, _) => Step::Panel("soundboard"),
        (DeckAction::StopSounds, _) => Step::StopSounds,
        (DeckAction::ToggleRecordingPause, Indicator::Recording) => Step::Record("pause"),
        (DeckAction::ToggleRecordingPause, Indicator::Paused) => Step::Record("resume"),
        (DeckAction::ToggleRecordingPause, Indicator::None) => Step::Nothing,
        // As in the tray: a recording starts from a call, and stops from anywhere.
        (DeckAction::ToggleRecording, Indicator::None) if ctx.in_voice => Step::Record("start"),
        (DeckAction::ToggleRecording, Indicator::None) => Step::Nothing,
        (DeckAction::ToggleRecording, _) => Step::Record("stop"),
        (DeckAction::ToggleAway | DeckAction::ToggleOffline | DeckAction::OpenChat, _) => {
            Step::Nothing
        }
    }
}

pub fn run(app: &AppHandle, action: DeckAction) {
    let (connected, indicator) = {
        let model = app.state::<std::sync::Mutex<crate::session::TrayModel>>();
        let model = model.lock().unwrap_or_else(|e| e.into_inner());
        (model.connected(), model.indicator())
    };
    let in_voice = app
        .state::<rust_livekit::SharedClient>()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .is_some();
    let ctx = Ctx {
        connected,
        dm: crate::soundboard::is_dm(app),
        in_voice,
        indicator,
        status: crate::status_commands::current(app),
    };
    match plan(action, ctx) {
        Step::Nothing => {}
        Step::SetStatus(target) => crate::status_commands::apply_from_menu(app, target),
        Step::OpenChat => {
            // Off the event loop, like the panels: building a window in a handler can deadlock on Windows.
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(err) = crate::windows::open_main(&app) {
                    eprintln!("[src-tauri] could not open the main window: {err}");
                }
            });
        }
        Step::Record(what) => crate::table_watch::record(app, what),
        Step::Panel(name) => {
            // Off the event loop: building a webview window inside a handler can deadlock on Windows.
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let result = match app.get_webview_window(&format!("panel-{name}")) {
                    Some(window) => window.close().map_err(|e| e.to_string()),
                    None => crate::windows::open(&app, name),
                };
                if let Err(err) = result {
                    eprintln!("[src-tauri] could not toggle the {name} panel: {err}");
                }
            });
        }
        // The same three things as `/sounds stop`.
        Step::StopSounds => {
            for frame in ["sound.stop", "scene.stop"] {
                if let Err(err) =
                    crate::commands::sync_command(app.state(), frame.into(), serde_json::json!({}))
                {
                    eprintln!("[src-tauri] could not send {frame}: {err}");
                }
            }
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                // Outside a call there is no voice to reset.
                let _ = crate::commands::voice_effect_set(app, "normal".into()).await;
            });
        }
    }
}

#[cfg(test)]
#[path = "../test/deck.rs"]
mod tests;
