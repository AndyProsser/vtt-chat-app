//! The Stream Deck actions that are not hotkeys (0.9.1): recording, sounds and two panels. [`plan`] decides what a
//! press does from what the app knows, and [`run`] does it. A press that does not apply (a player pressing Record,
//! Pause with nothing recording) does nothing. None of them opens the main window.

use tauri::{AppHandle, Manager};

use crate::recording::Indicator;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DeckAction {
    ToggleRecordingPause,
    ToggleRecording,
    ToggleSoundboard,
    StopSounds,
    ToggleHandouts,
    ToggleLoot,
}

pub const ALL: [DeckAction; 6] = [
    DeckAction::ToggleRecordingPause,
    DeckAction::ToggleRecording,
    DeckAction::ToggleSoundboard,
    DeckAction::StopSounds,
    DeckAction::ToggleHandouts,
    DeckAction::ToggleLoot,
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
}

#[derive(Debug, PartialEq, Eq)]
pub enum Step {
    Nothing,
    /// An action for the server's recording endpoint.
    Record(&'static str),
    /// Open this panel window, or close it if it is open.
    Panel(&'static str),
    StopSounds,
}

pub fn plan(action: DeckAction, ctx: Ctx) -> Step {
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
    };
    match plan(action, ctx) {
        Step::Nothing => {}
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
