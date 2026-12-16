//! Getting the player's attention while the window is closed or behind others: an unread dot on the tray
//! icon, and a desktop notification for the few things worth interrupting for.
//!
//! The rules (decided 2026-11-10; the whisper rule is Andy's):
//!
//! - Nothing happens while the player is looking at the window (it is shown **and** focused).
//! - **Public chat** from someone else counts as unread (the dot), with no pop-up: it is constant.
//! - **Whispers, handouts and loot** matter only **in-game**: connected to voice with a recording running.
//!   Then they count as unread, and a whisper or handout also gets a notification. Outside a game they are
//!   ignored here (they are still in the chat when the window is opened).
//! - **Reminders and changes to a session, and "summary ready"**, always get a notification: they are rare
//!   and they are the reason to hear from the app while it is closed.
//!
//! `classify` is the whole policy as a pure function; the rest of the file only carries it out.

use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant};

use rust_sync::ServerEvent;

use crate::notify_prefs::NotifyPrefs;
use serde_json::Value;
use tauri::{AppHandle, Manager};

/// What a server event is worth to a player who is not looking.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Attention {
    /// Adds one to the unread count.
    pub unread: bool,
    /// A notification to show: title and body.
    pub notify: Option<(String, String)>,
}

/// What `classify` needs to know about the moment.
#[derive(Debug, Clone, Copy)]
pub struct Context<'a> {
    pub self_id: &'a str,
    /// Connected to voice with a recording running.
    pub in_game: bool,
    /// The main window is shown and focused.
    pub attended: bool,
    /// What the player chose to hear about, and the quiet hours.
    pub prefs: &'a NotifyPrefs,
    /// Minutes after local midnight, for the quiet hours.
    pub minute: u16,
}

const NOTE_CHARS: usize = 90;

fn text(v: &Value, key: &str) -> String {
    v.get(key).and_then(Value::as_str).unwrap_or("").to_string()
}

fn who(data: &Value, key: &str) -> (String, String) {
    let from = data.get(key).cloned().unwrap_or(Value::Null);
    (text(&from, "userId"), text(&from, "name"))
}

fn shortened(text: &str) -> String {
    let one_line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if one_line.chars().count() <= NOTE_CHARS {
        return one_line;
    }
    let cut: String = one_line.chars().take(NOTE_CHARS).collect();
    format!("{}…", cut.trim_end())
}

pub fn classify(event: &ServerEvent, ctx: &Context<'_>) -> Attention {
    let mut attention = classify_kinds(event, ctx);
    if ctx.prefs.is_quiet(ctx.minute) {
        attention.notify = None;
    }
    attention
}

fn classify_kinds(event: &ServerEvent, ctx: &Context<'_>) -> Attention {
    if ctx.attended {
        return Attention::default();
    }
    let prefs = ctx.prefs;
    match event {
        ServerEvent::ChatMessage { data, .. } => {
            let (sender, _) = who(data, "from");
            // A notice is the server's own line about the table ("Mira joined Cellar"): never unread chat.
            let notice = text(data, "kind") == "notice";
            Attention {
                unread: prefs.chat && !notice && sender != ctx.self_id,
                notify: None,
            }
        }
        ServerEvent::Table { t, data } => match t.as_str() {
            "chat.whisper" if ctx.in_game && prefs.whispers => {
                let (sender, name) = who(data, "from");
                if sender == ctx.self_id {
                    return Attention::default();
                }
                Attention {
                    unread: true,
                    notify: Some((
                        format!("Whisper from {name}"),
                        shortened(&text(data, "text")),
                    )),
                }
            }
            "handout.shown" if ctx.in_game && prefs.table => Attention {
                unread: true,
                notify: Some((
                    "A handout was shared".into(),
                    shortened(&text(data, "title")),
                )),
            },
            "loot.dropped" | "loot.redropped" if ctx.in_game && prefs.table => Attention {
                unread: true,
                notify: None,
            },
            // Muted at the DM's request: said aloud whatever the settings, because the window is usually hidden and
            // the player should know why their microphone went quiet (and that they can unmute).
            "player.muteRequested" if ctx.in_game => Attention {
                unread: false,
                notify: Some((
                    "Your DM asked you to mute".into(),
                    "Your microphone was muted. Open the app and press unmute when you are back."
                        .into(),
                )),
            },
            // Lore Import finished and left the DM something to look at. Grouped with "summary ready": rare, and the
            // reason they walked away from the window.
            "lore.state"
                if prefs.sessions
                    && data.get("reviewReady").and_then(Value::as_bool) == Some(true) =>
            {
                Attention {
                    unread: false,
                    notify: Some((
                        "Lore Import is ready to review".into(),
                        "Open DM Tools to see what it found.".into(),
                    )),
                }
            }
            "notification" => match text(data, "kind").as_str() {
                // Who has answered an invitation is the DM's business, not worth a pop-up.
                "rsvp.changed" => Attention::default(),
                // Asking to join a campaign: a pop-up for the DM, and for the person who asked.
                "join_request" if !prefs.join_requests => Attention::default(),
                "join_decision" if !prefs.join_decisions => Attention::default(),
                // The DM gave you something: a pop-up (it says to add it to your sheet), under the table setting.
                "loot_given" if !prefs.table => Attention::default(),
                "loot_given" => Attention {
                    unread: false,
                    notify: Some((text(data, "title"), shortened(&text(data, "body")))),
                },
                _ if !prefs.sessions => Attention::default(),
                _ => Attention {
                    unread: false,
                    notify: Some((text(data, "title"), shortened(&text(data, "body")))),
                },
            },
            _ => Attention::default(),
        },
        _ => Attention::default(),
    }
}

/// How many things have happened since the player last looked.
#[derive(Default)]
pub struct Unread(AtomicU32);

impl Unread {
    pub fn count(&self) -> u32 {
        self.0.load(Ordering::Relaxed)
    }
}

/// Who this app's player is, learned when the server accepts the sign-in.
#[derive(Default)]
pub struct SelfId(std::sync::Mutex<String>);

/// Who this app's player is (empty before the server accepts the sign-in).
pub fn self_id(app: &AppHandle) -> String {
    app.state::<SelfId>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
}

/// Last notification shown, to keep a burst of whispers from becoming a burst of pop-ups.
#[derive(Default)]
pub struct LastNotified(std::sync::Mutex<Option<Instant>>);

const QUIET_BETWEEN_POPUPS: Duration = Duration::from_secs(3);

fn main_attended(app: &AppHandle) -> bool {
    app.get_webview_window(crate::windows::MAIN_LABEL)
        .is_some_and(|w| w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false))
}

fn in_game(app: &AppHandle) -> bool {
    let voice = app
        .state::<rust_livekit::SharedClient>()
        .lock()
        .unwrap()
        .is_some();
    voice
        && app
            .state::<std::sync::Mutex<crate::session::TrayModel>>()
            .lock()
            .unwrap()
            .recording_open()
}

/// Called for every server event; does nothing unless the player is not looking and it matters.
pub fn on_server_event(app: &AppHandle, event: &ServerEvent) {
    if let ServerEvent::AuthOk { user_id } = event {
        *app.state::<SelfId>()
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = user_id.clone();
        return;
    }
    let self_id = app
        .state::<SelfId>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    let attended = main_attended(app);
    let prefs = crate::account::data_dir(app)
        .map(|dir| NotifyPrefs::load(&dir))
        .unwrap_or_default();
    let ctx = Context {
        self_id: &self_id,
        in_game: in_game(app),
        attended,
        prefs: &prefs,
        minute: crate::notify_prefs::local_minute(),
    };
    let attention = classify(event, &ctx);
    if attention.unread {
        app.state::<Unread>().0.fetch_add(1, Ordering::Relaxed);
        crate::session::refresh_tray(app);
    }
    if let Some((title, body)) = attention.notify {
        let notified = app.state::<LastNotified>();
        {
            let mut last = notified.0.lock().unwrap_or_else(|e| e.into_inner());
            if last.is_some_and(|at| at.elapsed() < QUIET_BETWEEN_POPUPS) {
                return;
            }
            *last = Some(Instant::now());
        }
        use tauri_plugin_notification::NotificationExt;
        if let Err(err) = app.notification().builder().title(title).body(body).show() {
            eprintln!("[src-tauri] could not show a notification: {err}");
        }
    }
}

/// The player is looking again: the dot goes.
pub fn clear(app: &AppHandle) {
    if app.state::<Unread>().0.swap(0, Ordering::Relaxed) != 0 {
        crate::session::refresh_tray(app);
    }
}

#[cfg(test)]
#[path = "../test/attention.rs"]
mod tests;
