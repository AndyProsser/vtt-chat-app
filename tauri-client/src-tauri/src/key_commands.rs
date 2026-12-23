//! The player's keys as the shell holds them, and the commands the Hotkeys tab uses.
//!
//! On Wayland the desktop owns the keys: the app only shows what it was given. Everywhere else the tab changes
//! them here and they are registered again at once.

use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::consts::KEYS_CHANGED_EVENT;
use crate::keys::{self, Bindings, Chord, KeyAction};

/// The desktop's own description of each shortcut it bound.
pub type DesktopKeys = HashMap<KeyAction, String>;

#[derive(Debug)]
pub struct KeysState {
    pub bindings: Bindings,
    /// `Some` when the desktop owns the keys.
    pub desktop: Option<DesktopKeys>,
    /// Actions whose key could not be registered.
    pub problems: HashMap<KeyAction, String>,
    /// Why there are no global keys at all.
    pub unavailable: Option<String>,
    /// Whether the desktop's page for the keys can be opened from here.
    pub openable: bool,
}

impl Default for KeysState {
    fn default() -> Self {
        Self {
            bindings: Bindings::defaults(),
            desktop: None,
            problems: HashMap::new(),
            unavailable: None,
            openable: false,
        }
    }
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct KeysView {
    /// `app`: changed here. `desktop`: changed in the desktop's settings.
    pub source: &'static str,
    pub unavailable: Option<String>,
    /// The desktop holds the keys and has given them to us, on a desktop whose page we can open.
    pub can_open_settings: bool,
    pub actions: Vec<ActionView>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ActionView {
    pub id: &'static str,
    pub label: &'static str,
    pub key: Option<String>,
    pub problem: Option<String>,
}

pub fn view(state: &KeysState) -> KeysView {
    let actions = KeyAction::ALL
        .into_iter()
        .map(|action| ActionView {
            id: action.id(),
            label: action.description(),
            key: match &state.desktop {
                Some(desktop) => desktop.get(&action).map(|t| keys::pretty_trigger(t)),
                None => state.bindings.get(action).map(Chord::to_string),
            },
            problem: state.problems.get(&action).cloned(),
        })
        .collect();
    KeysView {
        source: if state.desktop.is_some() {
            "desktop"
        } else {
            "app"
        },
        unavailable: state.unavailable.clone(),
        can_open_settings: state.openable
            && state.unavailable.is_none()
            && state.desktop.as_ref().is_some_and(|keys| !keys.is_empty()),
        actions,
    }
}

pub fn state(app: &AppHandle) -> MutexGuard<'_, KeysState> {
    app.state::<Mutex<KeysState>>()
        .inner()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

/// Tells the panels, and returns what it told them.
pub fn announce(app: &AppHandle) -> KeysView {
    let view = view(&state(app));
    let _ = app.emit(KEYS_CHANGED_EVENT, &view);
    view
}

#[tauri::command]
pub fn keys_get(app: AppHandle) -> KeysView {
    view(&state(&app))
}

#[tauri::command]
pub fn keys_set(app: AppHandle, action: String, key: Option<String>) -> Result<KeysView, String> {
    let action = KeyAction::from_id(&action).ok_or_else(|| format!("unknown action: {action}"))?;
    let chord = key
        .map(|k| Chord::parse(&k))
        .transpose()
        .map_err(|e| e.message())?;
    let mut next = editable(&app)?;
    next.set(action, chord).map_err(|e| e.message())?;
    change(&app, next, Some(action))
}

#[tauri::command]
pub fn keys_reset(app: AppHandle) -> Result<KeysView, String> {
    editable(&app)?;
    change(&app, Bindings::defaults(), None)
}

#[tauri::command]
pub fn keys_open_settings(app: AppHandle) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    if state(&app).openable {
        return crate::portal_keys::open_settings(&app);
    }
    let _ = app;
    Err("This desktop's settings can't be opened from here.".to_string())
}

/// The current bindings, when this app is the one that changes them.
fn editable(app: &AppHandle) -> Result<Bindings, String> {
    let state = state(app);
    if state.desktop.is_some() {
        return Err("Change this in your desktop's settings.".to_string());
    }
    Ok(state.bindings.clone())
}

/// Registers and saves `next`. If the key just chosen for `chosen` cannot be registered, the old keys stay.
fn change(app: &AppHandle, next: Bindings, chosen: Option<KeyAction>) -> Result<KeysView, String> {
    // A release for a key that is about to be unregistered would never arrive.
    crate::hotkeys::release_push_to_talk(app);
    let previous = state(app).bindings.clone();
    let problems = crate::hotkeys::register(app, &next);
    if let Some(problem) = chosen.and_then(|a| problems.get(&a)) {
        let problem = problem.clone();
        crate::hotkeys::register(app, &previous);
        return Err(problem);
    }
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    keys::save(&dir, &next).map_err(|e| format!("could not save the keys: {e}"))?;
    {
        let mut state = state(app);
        state.bindings = next;
        state.problems = problems;
    }
    Ok(announce(app))
}

#[cfg(test)]
#[path = "../test/key_commands.rs"]
mod tests;
