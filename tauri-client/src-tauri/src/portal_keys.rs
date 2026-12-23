//! Global shortcuts on Wayland, through the desktop's portal.
//!
//! The desktop owns the keys: the app asks for the ones in its bindings, shows what it was given, and hears them go
//! down and up. Everything is signal driven; nothing polls.

use std::collections::HashSet;
use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;

use ashpd::desktop::global_shortcuts::{
    Activated, Deactivated, GlobalShortcuts, NewShortcut, Shortcut, ShortcutsChanged,
};
use ashpd::zbus::Message;
use futures_util::StreamExt;
use tauri::{AppHandle, Manager};

use crate::desktop_id;
use crate::hotkeys::{action_for, dispatch, release_push_to_talk};
use crate::key_commands::{announce, state, DesktopKeys};
use crate::keys::KeyAction;

/// Why there are no global keys, in words for the Hotkeys tab.
pub fn why(error: &str) -> String {
    if error.to_ascii_lowercase().contains("cancel") {
        "Global keys are off: the desktop's dialog was closed. Restart VTT Chat to be asked again."
            .to_string()
    } else {
        format!("Global keys are unavailable on this desktop ({error}).")
    }
}

/// The shortcuts that are down. The desktop repeats "pressed" for as long as a key is held; only the first may act.
#[derive(Default)]
struct Down(HashSet<String>);

impl Down {
    /// Whether this signal is news.
    fn passes(&mut self, id: &str, pressed: bool) -> bool {
        if pressed {
            self.0.insert(id.to_string())
        } else {
            self.0.remove(id);
            true
        }
    }
}

/// What a signal from the portal says.
enum Heard {
    /// A shortcut's id, and whether its key went down.
    Key(String, bool),
    Changed(Vec<Shortcut>),
}

/// Reads one signal. All of them come off **one** stream so that they are handled in the order they happened: with a
/// stream each, a quick tap could be handled release-first and leave the microphone open.
fn heard(message: &Message) -> Option<Heard> {
    let header = message.header();
    let body = message.body();
    match header.member()?.as_str() {
        "Activated" => {
            let e: Activated = body.deserialize().ok()?;
            Some(Heard::Key(e.shortcut_id().to_string(), true))
        }
        "Deactivated" => {
            let e: Deactivated = body.deserialize().ok()?;
            Some(Heard::Key(e.shortcut_id().to_string(), false))
        }
        "ShortcutsChanged" => {
            let e: ShortcutsChanged = body.deserialize().ok()?;
            Some(Heard::Changed(e.shortcuts().to_vec()))
        }
        _ => None,
    }
}

/// Whether the desktop (`XDG_CURRENT_DESKTOP`) is one whose page for the keys we can open.
pub fn is_gnome(current_desktop: &str) -> bool {
    current_desktop.split(':').any(|name| name == "GNOME")
}

/// How long GNOME gets to notice the entry is listed, and then to draw the page, before it is hidden again.
const NOTICE: Duration = Duration::from_secs(2);
const DRAW: Duration = Duration::from_secs(5);

/// Opens GNOME's page for this app, where the keys are changed. The entry is listed only for as long as that takes,
/// so there is no second "VTT Chat" among the apps; the page stays usable after it is hidden.
pub fn open_settings(app: &AppHandle) -> Result<(), String> {
    let (Some(data), Some(exec)) = (data_dir(app), program()) else {
        return Err("Could not find the app's desktop entry.".to_string());
    };
    desktop_id::write_shown(&data, &exec).map_err(|e| e.to_string())?;
    std::thread::spawn(move || {
        std::thread::sleep(NOTICE);
        let mut settings = Command::new("gnome-control-center");
        settings.args(["applications", &format!("{}.desktop", desktop_id::APP_ID)]);
        // An AppImage points these at its own libraries, which would break a system program.
        if std::env::var_os("APPIMAGE").is_some() {
            for name in APPIMAGE_ONLY {
                settings.env_remove(name);
            }
        }
        let child = settings.spawn();
        std::thread::sleep(DRAW);
        if let Err(err) = desktop_id::write(&data, &exec) {
            eprintln!("[src-tauri] could not hide the desktop entry again: {err}");
        }
        match child {
            // Reaped here: when Settings was not already open, this is Settings itself.
            Ok(mut child) => drop(child.wait()),
            Err(err) => eprintln!("[src-tauri] could not open the desktop's settings: {err}"),
        }
    });
    Ok(())
}

const APPIMAGE_ONLY: [&str; 6] = [
    "LD_LIBRARY_PATH",
    "GIO_MODULE_DIR",
    "GTK_PATH",
    "GTK_DATA_PREFIX",
    "GSETTINGS_SCHEMA_DIR",
    "GDK_PIXBUF_MODULE_FILE",
];

/// Asks the desktop for the keys and listens until the session ends.
pub fn start(app: AppHandle) {
    // From the start: on Wayland the tab never offers to change keys, even before the desktop has answered.
    state(&app).desktop = Some(DesktopKeys::new());
    state(&app).openable = std::env::var("XDG_CURRENT_DESKTOP").is_ok_and(|d| is_gnome(&d));
    tauri::async_runtime::spawn(async move {
        let error = match listen(&app).await {
            Ok(()) => "the desktop ended the session".to_string(),
            Err(error) => error.to_string(),
        };
        eprintln!("[src-tauri] global shortcuts stopped: {error}");
        // A key that is down can no longer come up.
        let held = app.clone();
        let _ = app.run_on_main_thread(move || release_push_to_talk(&held));
        {
            let mut state = state(&app);
            state.desktop = Some(DesktopKeys::new());
            state.unavailable = Some(why(&error));
        }
        announce(&app);
    });
}

fn data_dir(app: &AppHandle) -> Option<PathBuf> {
    std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| app.path().home_dir().ok().map(|h| h.join(".local/share")))
}

/// The program a desktop entry should start: the AppImage itself, not the copy it unpacked to.
fn program() -> Option<String> {
    std::env::var("APPIMAGE").ok().or_else(|| {
        std::env::current_exe()
            .ok()
            .map(|p| p.to_string_lossy().into_owned())
    })
}

/// Writes the desktop file the portal needs before it will talk to us.
fn name_ourselves(app: &AppHandle) {
    let (Some(dir), Some(exec)) = (data_dir(app), program()) else {
        return;
    };
    if let Err(err) = desktop_id::write(&dir, &exec) {
        eprintln!("[src-tauri] could not write the desktop entry: {err}");
    }
}

fn store(app: &AppHandle, shortcuts: &[Shortcut]) {
    let given = shortcuts
        .iter()
        .filter(|s| !s.trigger_description().is_empty())
        .filter_map(|s| {
            KeyAction::from_id(s.id()).map(|a| (a, s.trigger_description().to_string()))
        })
        .collect();
    state(app).desktop = Some(given);
    announce(app);
}

/// Acts where the plugin's handlers act, so both deliveries behave the same.
fn deliver(app: &AppHandle, id: &str, pressed: bool) {
    let Some(hotkey) = KeyAction::from_id(id).and_then(|a| action_for(a, pressed)) else {
        return;
    };
    let target = app.clone();
    let _ = app.run_on_main_thread(move || dispatch(&target, hotkey));
}

async fn listen(app: &AppHandle) -> Result<(), ashpd::Error> {
    name_ourselves(app);
    // Must come before any other portal call, or the desktop guesses our name from how we were launched.
    // An older desktop has no registry but still has shortcuts, so a failure here is not the end: one that does
    // need our name refuses at the bind, and says so there.
    if let Err(err) = ashpd::register_host_app(desktop_id::APP_ID.parse()?).await {
        eprintln!("[src-tauri] could not register with the desktop's portal: {err}");
    }
    let portal = GlobalShortcuts::new().await?;
    let mut signals = portal.receive_all_signals().await?;
    let session = portal.create_session(Default::default()).await?;
    let mut closed = session.receive_closed().await?;

    let bindings = state(app).bindings.clone();
    let wanted: Vec<NewShortcut> = KeyAction::ALL
        .into_iter()
        .filter_map(|action| {
            let trigger = bindings.get(action)?.portal_trigger();
            Some(
                NewShortcut::new(action.id(), action.description())
                    .preferred_trigger(trigger.as_str()),
            )
        })
        .collect();
    let bound = portal
        .bind_shortcuts(&session, &wanted, None, Default::default())
        .await?
        .response()?;
    store(app, bound.shortcuts());

    let mut held = Down::default();
    loop {
        tokio::select! {
            Some(message) = signals.next() => match heard(&message) {
                Some(Heard::Key(id, pressed)) => {
                    if held.passes(&id, pressed) {
                        deliver(app, &id, pressed);
                    }
                }
                Some(Heard::Changed(shortcuts)) => {
                    // The key that was held may be bound no more, and then its release never comes.
                    let target = app.clone();
                    let _ = app.run_on_main_thread(move || release_push_to_talk(&target));
                    store(app, &shortcuts);
                }
                None => {}
            },
            _ = closed.next() => return Ok(()),
            else => return Ok(()),
        }
    }
}

#[cfg(test)]
#[path = "../test/portal_keys.rs"]
mod tests;
