use std::collections::HashMap;

use rust_livekit::SharedClient;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::consts::MICROPHONE_STATE_EVENT;
use crate::keys::{self, Bindings, KeyAction};
use crate::mic_gate::MicGate;
use crate::ptt::Ptt;

/// What a key does, decoupled from *how* it was delivered: the global-shortcut plugin (Windows, macOS, X11),
/// the desktop's portal (Wayland), the tray or `--action`. Which key does it is [`crate::keys`]' business.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HotkeyAction {
    PushToTalkPressed,
    PushToTalkReleased,
    ToggleMute,
    TogglePanel,
    /// Ends the private talk this player is in (the DM or the player taken aside); starting one has no hotkey.
    EndAside,
    /// Opens Recall (0.8.0), when this is the DM of a table that offers it.
    OpenRecall,
    OpenHelp,
    HangUp,
}

impl HotkeyAction {
    /// Parses the action name sent by a panel page's key handler. Returns `None` for anything
    /// unrecognized rather than defaulting, so a typo can't silently unmute the microphone.
    pub fn from_name(name: &str) -> Option<Self> {
        match name {
            "toggle_mute" => Some(Self::ToggleMute),
            "toggle_panel" => Some(Self::TogglePanel),
            "end_aside" => Some(Self::EndAside),
            "open_recall" => Some(Self::OpenRecall),
            _ => None,
        }
    }
}

/// The pure half of a mute toggle: given an action and the current mute, what should it become?
/// `None` means this action doesn't decide that. Push-to-talk has its own rules, in [`crate::ptt`].
pub fn mute_state_for(action: HotkeyAction, currently_muted: bool) -> Option<bool> {
    (action == HotkeyAction::ToggleMute).then_some(!currently_muted)
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MicrophoneStatePayload {
    /// The player's own mute choice.
    pub muted: bool,
    /// The consent gate is holding the mic closed regardless (a start cue is playing).
    pub gated: bool,
    /// Muted because the DM asked: the panels offer a one-click unmute and name the DM.
    pub requested: bool,
}

/// Records the player's mute choice, applies it to the microphone through the consent gate, and
/// tells everyone who needs to know: the panels (`livekit:microphone`), the server (roster) and
/// the tray. The one place that changes the player's mute — the hotkey path (`dispatch`, below)
/// and the UI mute button (`commands::set_microphone_muted`) both call it, so a click and a
/// keypress can't drift.
/// The DM asked this player to mute (`player.muteRequested`). Mutes exactly as the mute button does, then tells the
/// panels why (`requested`). A mic that is already shut is left alone and says nothing.
pub fn mute_on_request(app: &AppHandle) {
    if app.state::<MicGate>().note_request() {
        apply_microphone_mute(app, true);
    }
}

pub fn apply_microphone_mute(app: &AppHandle, muted: bool) {
    app.state::<Ptt>().overridden();
    set_mute(app, muted);
}

/// The same, for push-to-talk itself, which must not count as someone else changing the mute.
fn set_mute(app: &AppHandle, muted: bool) {
    if !muted {
        // Unmuting while Away means the player is back.
        crate::status_commands::on_unmute(app);
    }
    let gate = app.state::<MicGate>();
    let effective = gate.set_user_muted(muted);
    push_mute_to_client(app, effective);
    crate::session::announce_voice_state(app, None);
    crate::session::refresh_tray(app);
}

/// Sends the *effective* mute (player's choice OR consent gate) to the LiveKit client and emits
/// the state the panels render. A no-op on the client when no room is joined.
pub fn push_mute_to_client(app: &AppHandle, effective_muted: bool) {
    let state = app.state::<SharedClient>();
    let guard = match state.lock() {
        Ok(guard) => guard,
        Err(poisoned) => {
            eprintln!("[src-tauri] LiveKit client mutex poisoned; recovering to apply mute");
            poisoned.into_inner()
        }
    };
    if let Some(client) = guard.as_ref() {
        client.set_microphone_muted(effective_muted);
    }
    let gate = app.state::<MicGate>();
    let _ = app.emit(
        MICROPHONE_STATE_EVENT,
        MicrophoneStatePayload {
            muted: gate.user_muted(),
            gated: gate.gate_held(),
            requested: gate.requested(),
        },
    );
}

/// Whether the server being out of reach stops a key. Anything that would open the microphone, or that needs the
/// server (the aside, Recall), waits; anything that closes the microphone never does, or a drop in the middle of
/// talking would leave it open. Showing the window is local.
pub fn blocked_while_down(action: HotkeyAction, user_muted: bool) -> bool {
    match action {
        HotkeyAction::PushToTalkPressed | HotkeyAction::EndAside | HotkeyAction::OpenRecall => true,
        HotkeyAction::ToggleMute => user_muted,
        HotkeyAction::PushToTalkReleased
        | HotkeyAction::TogglePanel
        | HotkeyAction::OpenHelp
        | HotkeyAction::HangUp => false,
    }
}

/// Leaves voice, goes Offline and closes every window; the app stays in the tray. A DM with a recording open is
/// shown the window instead: as with the tray's Hang Up, they stop the recording first.
fn hang_up(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if crate::session::recording_holds_call(&app) {
            if let Err(err) = crate::windows::open_main(&app) {
                eprintln!("[src-tauri] could not open the main window: {err}");
            }
            return;
        }
        crate::status_commands::apply_from_menu(&app, crate::status::Status::Offline);
        crate::windows::close_every(&app);
    });
}

/// Applies an action. A no-op for microphone actions when not connected — hotkeys are live
/// before any room is joined, and pressing PTT then shouldn't be an error.
pub fn dispatch(app: &AppHandle, action: HotkeyAction) {
    if action == HotkeyAction::TogglePanel {
        // Off the event loop: building a webview window inside a handler can deadlock on Windows.
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            if let Err(err) = crate::windows::toggle_main(&app) {
                eprintln!("[src-tauri] could not show or hide the window: {err}");
            }
        });
        return;
    }

    if action == HotkeyAction::OpenHelp {
        // Off the event loop, as above.
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            if let Err(err) = crate::windows::open(&app, "help") {
                eprintln!("[src-tauri] could not open Help: {err}");
            }
        });
        return;
    }

    if action == HotkeyAction::HangUp {
        hang_up(app);
        return;
    }

    let down = crate::session::server_down(app);
    if down && !matches!(action, HotkeyAction::ToggleMute) && blocked_while_down(action, false) {
        return;
    }

    if action == HotkeyAction::EndAside {
        crate::aside::end_if_in_talk(app);
        return;
    }

    if action == HotkeyAction::OpenRecall {
        crate::recall::open(app);
        return;
    }

    if action == HotkeyAction::PushToTalkReleased {
        release_push_to_talk(app);
        return;
    }

    let currently_muted = {
        let state = app.state::<SharedClient>();
        let guard = match state.lock() {
            Ok(guard) => guard,
            Err(poisoned) => {
                eprintln!("[src-tauri] LiveKit client mutex poisoned; recovering to apply hotkey");
                poisoned.into_inner()
            }
        };
        if guard.is_none() {
            // Not in voice: an unmute asks whether to join instead of doing nothing.
            if action == HotkeyAction::ToggleMute && !down {
                drop(guard);
                let _ = crate::windows::open_main(app);
                let _ = app.emit(crate::status_commands::OFFER_CONNECT_EVENT, ());
            }
            return;
        }
        // The player's own choice, not the effective state: while the consent gate holds the mic
        // closed, "toggle" must still flip what the *player* asked for.
        app.state::<MicGate>().user_muted()
    };

    // The keys wait for the server, as the buttons do, except those that close the microphone.
    if down && blocked_while_down(action, currently_muted) {
        return;
    }

    if action == HotkeyAction::PushToTalkPressed {
        if let Some(muted) = app.state::<Ptt>().press(currently_muted) {
            set_mute(app, muted);
        }
        return;
    }

    let Some(muted) = mute_state_for(action, currently_muted) else {
        return;
    };

    apply_microphone_mute(app, muted);
}

/// Puts the mute back as the key found it. Waits for neither the server nor voice: it only ever closes the mic.
pub fn release_push_to_talk(app: &AppHandle) {
    if let Some(muted) = app.state::<Ptt>().release() {
        set_mute(app, muted);
    }
}

/// What a key going down or up means. Only push-to-talk acts on the way up.
pub fn action_for(action: KeyAction, pressed: bool) -> Option<HotkeyAction> {
    let on_press = match action {
        KeyAction::PushToTalk => {
            return Some(if pressed {
                HotkeyAction::PushToTalkPressed
            } else {
                HotkeyAction::PushToTalkReleased
            });
        }
        KeyAction::ToggleMute => HotkeyAction::ToggleMute,
        KeyAction::TogglePanel => HotkeyAction::TogglePanel,
        KeyAction::EndAside => HotkeyAction::EndAside,
        KeyAction::OpenRecall => HotkeyAction::OpenRecall,
        KeyAction::OpenHelp => HotkeyAction::OpenHelp,
        KeyAction::HangUp => HotkeyAction::HangUp,
    };
    pressed.then_some(on_press)
}

/// Loads the player's keys and registers them. A key that cannot be registered degrades the experience and is
/// shown in the Hotkeys tab; it never blocks startup.
pub fn start(app: &AppHandle) {
    let bindings = app
        .path()
        .app_config_dir()
        .map(|dir| keys::load(&dir))
        .unwrap_or_else(|_| Bindings::defaults());
    // On Wayland the plugin's thread is X11-only (tauri-apps/tao#543): registration *succeeds* and then
    // silently never fires. There the desktop's portal takes the keys instead.
    #[cfg(target_os = "linux")]
    if is_wayland() {
        crate::key_commands::state(app).bindings = bindings;
        crate::portal_keys::start(app.clone());
        return;
    }
    let problems = register(app, &bindings);
    let mut state = crate::key_commands::state(app);
    state.bindings = bindings;
    state.problems = problems;
}

/// Replaces whatever is registered with `bindings`, one key at a time so that one refusal costs only that key.
pub fn register(app: &AppHandle, bindings: &Bindings) -> HashMap<KeyAction, String> {
    if let Err(err) = app.global_shortcut().unregister_all() {
        eprintln!("[src-tauri] could not clear the global shortcuts: {err}");
    }
    let mut problems = HashMap::new();
    for action in KeyAction::ALL {
        let Some(chord) = bindings.get(action) else {
            continue;
        };
        let registered = chord
            .to_string()
            .parse::<Shortcut>()
            .map_err(|e| e.to_string())
            .and_then(|shortcut| {
                app.global_shortcut()
                    .on_shortcut(shortcut, move |app, _shortcut, event| {
                        let pressed = event.state() == ShortcutState::Pressed;
                        if let Some(hotkey) = action_for(action, pressed) {
                            dispatch(app, hotkey);
                        }
                    })
                    .map_err(|e| e.to_string())
            });
        if let Err(err) = registered {
            eprintln!("[src-tauri] could not register {chord} ({err})");
            problems.insert(action, "Another program may be using this key.".to_string());
        }
    }
    problems
}

#[cfg(target_os = "linux")]
fn is_wayland() -> bool {
    std::env::var("XDG_SESSION_TYPE")
        .map(|value| value.eq_ignore_ascii_case("wayland"))
        .unwrap_or(false)
        || std::env::var("WAYLAND_DISPLAY").is_ok()
}

#[cfg(test)]
#[path = "../test/hotkeys.rs"]
mod tests;
