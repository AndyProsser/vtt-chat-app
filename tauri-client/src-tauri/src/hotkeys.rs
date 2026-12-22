use rust_livekit::SharedClient;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

use crate::consts::{MICROPHONE_STATE_EVENT, PANEL_TOGGLE_EVENT};
use crate::mic_gate::MicGate;
use crate::ptt::Ptt;

/// The three bindings from the Stage 2 spec §1, decoupled from *how* the key was delivered.
///
/// Two independent paths produce these (spec Amendment A): the global-shortcut plugin, which
/// works on Windows/macOS/X11 and silently no-ops on Wayland, and a panel-page key
/// handler, which is app-focused-only but works everywhere. Both call `dispatch`, and both must
/// be safe to fire for the same physical keypress — see `mute_state_for`'s idempotence.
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
/// talking would leave it open. Opening a panel is local.
pub fn blocked_while_down(action: HotkeyAction, user_muted: bool) -> bool {
    match action {
        HotkeyAction::PushToTalkPressed | HotkeyAction::EndAside | HotkeyAction::OpenRecall => true,
        HotkeyAction::ToggleMute => user_muted,
        HotkeyAction::PushToTalkReleased | HotkeyAction::TogglePanel => false,
    }
}

/// Applies an action. A no-op for microphone actions when not connected — hotkeys are live
/// before any room is joined, and pressing PTT then shouldn't be an error.
pub fn dispatch(app: &AppHandle, action: HotkeyAction) {
    if action == HotkeyAction::TogglePanel {
        let _ = app.emit(PANEL_TOGGLE_EVENT, ());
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

fn toggle_mute_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyM)
}

fn end_aside_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyE)
}

fn open_recall_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyR)
}

fn toggle_panel_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyP)
}

/// Registers the OS-level shortcuts. Failures are logged and swallowed — a shortcut already
/// claimed by another app degrades the experience but must not block startup.
///
/// Two deliberate absences here, both confirmed by running the app rather than inferred:
///
/// - **Push-to-talk is not registered globally, on any platform.** `global-hotkey` has no
///   scancode mapping for bare modifier keys — confirmed live with Right Ctrl, which failed
///   with "Unknown scancode for key: ControlRight" everywhere, not just on Wayland. PTT was
///   rebound to Left Ctrl 2026-08-14 (easier to hold with a mouse in the right hand); the same
///   bare-modifier limitation is expected to apply equally, not separately re-confirmed. PTT is
///   therefore app-focused only, delivered by a panel page's key handler, which reads
///   `event.code === 'ControlLeft'` fine. Attempting the OS-level registration anyway would
///   only print an error on every launch.
/// - **On Wayland nothing registered here ever fires.** The underlying `global-hotkey`/`tao`
///   shortcut thread is X11-specific and disabled on Wayland (tauri-apps/tao#543), so
///   registration *succeeds* and then silently does nothing. That is why the panel-page
///   handler exists as a second path; see the Stage 2 spec, Amendment A.
pub fn register_global_shortcuts(app: &AppHandle) {
    if is_wayland() {
        eprintln!(
            "[src-tauri] Wayland session detected: OS-level global shortcuts are unavailable \
             (global-hotkey is X11-only). Mute and panel toggle will work only while a panel \
             has focus, via its own key handler."
        );
    }

    // Registered one at a time, not as a batch. `on_shortcuts` is all-or-nothing: one
    // unregisterable binding aborts the whole call, which is how push-to-talk's failure
    // silently cost mute *and* panel toggle their global paths.
    register_one(app, toggle_mute_shortcut(), |state| {
        // Key-down only; acting on both edges would toggle twice per press.
        (state == ShortcutState::Pressed).then_some(HotkeyAction::ToggleMute)
    });
    register_one(app, toggle_panel_shortcut(), |state| {
        (state == ShortcutState::Pressed).then_some(HotkeyAction::TogglePanel)
    });
    register_one(app, end_aside_shortcut(), |state| {
        (state == ShortcutState::Pressed).then_some(HotkeyAction::EndAside)
    });
    register_one(app, open_recall_shortcut(), |state| {
        (state == ShortcutState::Pressed).then_some(HotkeyAction::OpenRecall)
    });
}

fn register_one(
    app: &AppHandle,
    shortcut: Shortcut,
    to_action: impl Fn(ShortcutState) -> Option<HotkeyAction> + Send + Sync + 'static,
) {
    let result = app
        .global_shortcut()
        .on_shortcut(shortcut, move |app, _shortcut, event| {
            if let Some(action) = to_action(event.state()) {
                dispatch(app, action);
            }
        });

    if let Err(err) = result {
        eprintln!(
            "[src-tauri] could not register global shortcut {shortcut:?} ({err}); \
             a panel-page key handler still covers the app-focused case"
        );
    }
}

fn is_wayland() -> bool {
    std::env::var("XDG_SESSION_TYPE")
        .map(|value| value.eq_ignore_ascii_case("wayland"))
        .unwrap_or(false)
        || std::env::var("WAYLAND_DISPLAY").is_ok()
}

#[cfg(test)]
#[path = "../test/hotkeys.rs"]
mod tests;
