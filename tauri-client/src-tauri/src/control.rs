//! Control and status from the command line, for a Stream Deck button or a desktop's custom shortcut.
//!
//! `--action <name>` is forwarded to the running app by the single-instance plugin and goes through the same
//! `dispatch` as the hotkeys. `--status` talks to nobody: single-instance is one-way, so the running app keeps a
//! small state file up to date and the flag prints it. Whether that file is to be believed is decided by a lock
//! the running app holds, which the OS drops with the process, so a crash cannot leave a stale "connected".

use std::fs::{self, File};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::hotkeys::HotkeyAction;

const DIR_NAME: &str = "vtt-chat";
const LOCK_FILE: &str = "app.lock";
const STATUS_FILE: &str = "status.json";

/// What may be asked for. Push-to-talk is left out on purpose: a press whose release never arrives
/// would leave the microphone open.
const ACTIONS: [&str; 3] = ["toggle-mute", "end-aside", "open-recall"];

#[derive(Debug, PartialEq, Eq)]
pub enum Request {
    Status,
    Action(HotkeyAction),
    Invalid(String),
}

/// What `--action` or `--status` was asked for, or `None` for an ordinary launch.
pub fn parse_args(args: &[String]) -> Option<Request> {
    let mut rest = args.iter().skip(1);
    while let Some(arg) = rest.next() {
        if arg == "--status" {
            return Some(Request::Status);
        }
        let name = if arg == "--action" {
            rest.next().map(String::as_str).unwrap_or("")
        } else if let Some(name) = arg.strip_prefix("--action=") {
            name
        } else {
            continue;
        };
        let dashed = name.replace('_', "-");
        let action = ACTIONS
            .contains(&dashed.as_str())
            .then(|| HotkeyAction::from_name(&dashed.replace('-', "_")))
            .flatten();
        return Some(match action {
            Some(action) => Request::Action(action),
            None => Request::Invalid(format!("--action takes one of: {}", ACTIONS.join(", "))),
        });
    }
    None
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub running: bool,
    /// Signed in and connected to the server.
    pub connected: bool,
    pub in_voice: bool,
    pub muted: bool,
    /// `off`, `recording` or `paused`.
    pub recording: String,
    pub unread: u32,
}

impl Default for Status {
    fn default() -> Self {
        Self {
            running: false,
            connected: false,
            in_voice: false,
            muted: false,
            recording: "off".into(),
            unread: 0,
        }
    }
}

/// Where the lock and the state file live: the user's runtime directory where there is one (Linux), otherwise the
/// temp directory, which is per-user on Windows and macOS.
pub fn default_dir() -> PathBuf {
    match std::env::var_os("XDG_RUNTIME_DIR").filter(|d| !d.is_empty()) {
        Some(dir) => PathBuf::from(dir).join(DIR_NAME),
        None => {
            let user = std::env::var("USER").unwrap_or_default();
            std::env::temp_dir().join(format!("{DIR_NAME}-{user}"))
        }
    }
}

/// What the running app says about itself, or the "not running" default.
pub fn read(dir: &Path) -> Status {
    let Ok(lock) = File::open(dir.join(LOCK_FILE)) else {
        return Status::default();
    };
    // Getting a shared lock means nobody holds the exclusive one: the app is gone.
    if lock.try_lock_shared().is_ok() {
        return Status::default();
    }
    fs::read(dir.join(STATUS_FILE))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or(Status {
            running: true,
            ..Status::default()
        })
}

/// Held by the running app for as long as it lives.
pub struct Publisher {
    dir: PathBuf,
    _lock: File,
}

impl Publisher {
    pub fn start(dir: &Path) -> std::io::Result<Self> {
        fs::create_dir_all(dir)?;
        let lock = File::options()
            .create(true)
            .truncate(false)
            .write(true)
            .open(dir.join(LOCK_FILE))?;
        // A `--status` reading at this instant holds a shared lock for a moment.
        let mut tries = 0;
        while let Err(err) = lock.try_lock() {
            tries += 1;
            if tries > 20 {
                return Err(err.into());
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        let publisher = Self {
            dir: dir.to_path_buf(),
            _lock: lock,
        };
        publisher.publish(&Status {
            running: true,
            ..Status::default()
        });
        Ok(publisher)
    }

    /// Replaces the state file in one step, so a reader never sees half of it. Failure costs a
    /// Stream Deck button its colour and nothing else, so it is not reported.
    pub fn publish(&self, status: &Status) {
        let Ok(json) = serde_json::to_vec(status) else {
            return;
        };
        let next = self.dir.join(format!("{STATUS_FILE}.new"));
        if fs::write(&next, json).is_ok() {
            let _ = fs::rename(&next, self.dir.join(STATUS_FILE));
        }
    }
}

/// Called once by the running app, after single-instance has decided it is the one.
pub fn start(app: &AppHandle) {
    match Publisher::start(&default_dir()) {
        Ok(publisher) => {
            app.manage(publisher);
        }
        Err(err) => eprintln!("[src-tauri] --status will not work: {err}"),
    }
}

/// Publishes the current state. Called wherever the tray is refreshed: it shows the same things.
pub fn publish_state(app: &AppHandle, connected: bool, recording: &str, unread: u32) {
    let Some(publisher) = app.try_state::<Publisher>() else {
        return;
    };
    let in_voice = app
        .state::<rust_livekit::SharedClient>()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .is_some();
    publisher.publish(&Status {
        running: true,
        connected,
        in_voice,
        muted: app.state::<crate::mic_gate::MicGate>().effective(),
        recording: recording.into(),
        unread,
    });
}

#[cfg(test)]
#[path = "../test/control.rs"]
mod tests;
