//! The tray icon: what the app is doing, told truthfully at a glance. A hidden app must never be
//! ambiguous about whether it is live, muted or being recorded (CLAUDE.md §8.1, §8.4), so the icon
//! is derived from the same state the audio path uses, never from a panel.

use crate::recording::Indicator;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrayState {
    /// Not connected to the server (or signed out): nothing is happening.
    Disconnected,
    /// Connected to the server, not in a call.
    NotInCall,
    /// In a call.
    InCall,
    /// In a call, but Away.
    Away,
    /// A recording is running (whatever else is going on): the most important thing to show.
    Recording,
    /// A recording is paused.
    Paused,
}

/// Priority: not connected beats everything (no state can be trusted); then a recording, because being recorded is
/// what a player most needs to see. Mute is not a state: it is a slash over whichever of these applies.
pub fn tray_state(
    connected: bool,
    in_voice: bool,
    status: crate::status::Status,
    indicator: Indicator,
) -> TrayState {
    if !connected {
        return TrayState::Disconnected;
    }
    match indicator {
        Indicator::Recording => TrayState::Recording,
        Indicator::Paused => TrayState::Paused,
        Indicator::None if !in_voice => TrayState::NotInCall,
        Indicator::None if status == crate::status::Status::Away => TrayState::Away,
        Indicator::None => TrayState::InCall,
    }
}

/// Whether the icon carries the muted slash: only in a call is there a microphone to speak of.
pub fn shows_muted(in_voice: bool, mic_closed: bool) -> bool {
    in_voice && mic_closed
}

impl TrayState {
    pub fn tooltip(self) -> &'static str {
        match self {
            Self::Disconnected => "VTT Chat — not connected",
            Self::NotInCall => "VTT Chat — not in a call",
            Self::InCall => "VTT Chat — in a call",
            Self::Away => "VTT Chat — away",
            Self::Recording => "VTT Chat — this session is being recorded",
            Self::Paused => "VTT Chat — recording paused",
        }
    }

    /// The word `--status` reports, for a Stream Deck button to pick its look by.
    pub fn name(self) -> &'static str {
        match self {
            Self::Disconnected => "disconnected",
            Self::NotInCall => "not-in-call",
            Self::InCall => "in-call",
            Self::Away => "away",
            Self::Recording => "recording",
            Self::Paused => "paused",
        }
    }

    /// Badge colour (RGB). Paused is also hollow, so it differs from recording by shape.
    fn colour(self) -> [u8; 3] {
        match self {
            Self::Disconnected | Self::NotInCall => [0x8a, 0x8f, 0x98],
            Self::Away => [0xe0, 0xa1, 0x2b],
            Self::InCall => [0x2e, 0xb8, 0x6c],
            Self::Recording | Self::Paused => [0xe5, 0x39, 0x35],
        }
    }
}

pub const ICON_SIZE: u32 = 64;

/// The unread dot (top right): a warm orange, which no state badge uses.
const UNREAD_COLOUR: [u8; 3] = [0xff, 0x8a, 0x1f];

/// Badge geometry: a disc in the bottom-right corner with a dark outline so it reads on any panel.
const BADGE_RADIUS: f32 = 13.0;
const BADGE_OUTLINE: f32 = 2.0;
const OUTLINE_COLOUR: [u8; 3] = [0x20, 0x20, 0x20];
/// The muted slash, bottom-left to top-right across the badge.
const SLASH_COLOUR: [u8; 3] = [0xff, 0xff, 0xff];
const SLASH_HALF_WIDTH: f32 = 2.5;

/// Box-filter downscale of square RGBA `from`×`from` to `to`×`to` (`from` a multiple of `to`).
/// Premultiplied while averaging so transparent pixels do not bleed their colour into the edge.
fn downscale(rgba: &[u8], from: u32, to: u32) -> Vec<u8> {
    let k = (from / to) as usize;
    let (from, to) = (from as usize, to as usize);
    let mut out = vec![0u8; to * to * 4];
    for y in 0..to {
        for x in 0..to {
            let (mut r, mut g, mut b, mut a) = (0u32, 0u32, 0u32, 0u32);
            for dy in 0..k {
                for dx in 0..k {
                    let i = ((y * k + dy) * from + x * k + dx) * 4;
                    let alpha = rgba[i + 3] as u32;
                    r += rgba[i] as u32 * alpha;
                    g += rgba[i + 1] as u32 * alpha;
                    b += rgba[i + 2] as u32 * alpha;
                    a += alpha;
                }
            }
            let o = (y * to + x) * 4;
            if let (Some(r), Some(g), Some(b)) =
                (r.checked_div(a), g.checked_div(a), b.checked_div(a))
            {
                out[o] = r as u8;
                out[o + 1] = g as u8;
                out[o + 2] = b as u8;
            }
            out[o + 3] = (a / (k * k) as u32) as u8;
        }
    }
    out
}

/// The app logo at tray size, decoded once.
fn logo() -> &'static [u8] {
    static LOGO: std::sync::OnceLock<Vec<u8>> = std::sync::OnceLock::new();
    LOGO.get_or_init(|| {
        let image = tauri::image::Image::from_bytes(include_bytes!("../icons/icon-256.png"))
            .expect("the bundled tray logo is a valid PNG");
        downscale(image.rgba(), image.width(), ICON_SIZE)
    })
}

/// The logo with a status badge bottom-right (like a file-sync client's tray icon): green live,
/// amber muted, red recording, red ring paused, grey badge on a greyed logo when disconnected.
pub fn render_icon_with(state: TrayState, muted: bool, unread: bool) -> Vec<u8> {
    let mut pixels = logo().to_vec();
    if state == TrayState::Disconnected {
        for p in pixels.as_chunks_mut::<4>().0.iter_mut() {
            let grey = (p[0] as u32 * 30 + p[1] as u32 * 59 + p[2] as u32 * 11) / 100;
            p[..3].fill(grey as u8);
        }
    }
    let [r, g, b] = state.colour();
    let centre = (ICON_SIZE - 14) as f32;
    for y in 0..ICON_SIZE {
        for x in 0..ICON_SIZE {
            let d = ((x as f32 - centre).powi(2) + (y as f32 - centre).powi(2)).sqrt();
            if d > BADGE_RADIUS {
                continue;
            }
            let hollow = state == TrayState::Paused && d <= 5.0;
            // Distance from the line x + y = 2 * centre.
            let off_slash = (x as f32 + y as f32 - 2.0 * centre).abs() / std::f32::consts::SQRT_2;
            let inside = d <= BADGE_RADIUS - BADGE_OUTLINE;
            let colour = if muted && inside && off_slash <= SLASH_HALF_WIDTH {
                SLASH_COLOUR
            } else if !inside || hollow {
                OUTLINE_COLOUR
            } else {
                [r, g, b]
            };
            let i = ((y * ICON_SIZE + x) * 4) as usize;
            pixels[i..i + 4].copy_from_slice(&[colour[0], colour[1], colour[2], 0xff]);
        }
    }
    if unread {
        let centre = BADGE_RADIUS + 1.0;
        for y in 0..ICON_SIZE {
            for x in 0..ICON_SIZE {
                let d = ((x as f32 - (ICON_SIZE as f32 - centre)).powi(2)
                    + (y as f32 - centre).powi(2))
                .sqrt();
                if d > BADGE_RADIUS {
                    continue;
                }
                let colour = if d > BADGE_RADIUS - BADGE_OUTLINE {
                    OUTLINE_COLOUR
                } else {
                    UNREAD_COLOUR
                };
                let i = ((y * ICON_SIZE + x) * 4) as usize;
                pixels[i..i + 4].copy_from_slice(&[colour[0], colour[1], colour[2], 0xff]);
            }
        }
    }
    pixels
}

// --- Tauri glue --------------------------------------------------------------------------------

const TRAY_ID: &str = "vtt-chat"; // shown by KDE's tray settings, so a readable name
const MENU_TOGGLE_MUTE: &str = "toggle_mute";
const MENU_QUIT: &str = "quit";
const MENU_SHOW: &str = "show";
const MENU_RECALL: &str = "recall";
const MENU_ONLINE: &str = "status_online";
const MENU_AWAY: &str = "status_away";
const MENU_OFFLINE: &str = "status_offline";
const MENU_STAY: &str = "stay";
const MENU_REC_START: &str = "recording_start";
const MENU_REC_PAUSE: &str = "recording_pause";
const MENU_REC_RESUME: &str = "recording_resume";
const MENU_REC_STOP: &str = "recording_stop";
const MENU_HANG_UP: &str = "hang_up";
const MENU_END_SESSION: &str = "end_session";

/// The labels and enabled state of the tray menu for a given status and mute. Pure, so it is testable:
/// the mute item reads "Mute" or "Unmute" and is left out while Offline (there is no voice to mute).
#[derive(Debug, PartialEq, Eq)]
pub struct MenuSpec {
    pub mute_label: &'static str,
    pub mute_shown: bool,
    /// Recall (0.8.0): shown only to the DM of a table that offers it.
    pub recall: bool,
}

#[cfg(test)]
pub fn menu_spec(status: crate::status::Status, user_muted: bool) -> MenuSpec {
    menu_spec_with_recall(status, user_muted, false)
}

pub fn menu_spec_with_recall(
    status: crate::status::Status,
    user_muted: bool,
    recall: bool,
) -> MenuSpec {
    MenuSpec {
        mute_label: if user_muted { "Unmute" } else { "Mute" },
        mute_shown: status != crate::status::Status::Offline,
        recall,
    }
}

/// Whether a menu item answers. With the server out of reach only "Show VTT Chat" and "Quit" do: everything else
/// (status, mute, recording, Recall) needs the server or the voice call that runs through it.
pub fn item_usable(id: &str, server_down: bool) -> bool {
    !server_down || id == MENU_SHOW || id == MENU_QUIT
}

/// One tray entry for recording or hanging up.
#[derive(Debug, PartialEq, Eq)]
pub struct MenuEntry {
    pub id: &'static str,
    pub label: &'static str,
    pub enabled: bool,
}

macro_rules! tray_png {
    ($name:literal) => {
        include_bytes!(concat!("../icons/tray/", $name, ".png")) as &'static [u8]
    };
}

/// The image for a plain menu item: a 16 px PNG made by `scripts/gen-tray-icons.mjs`. Grey, so it needs no theme of its
/// own; colour is kept for the status you are in and for recording. Real images rather than emoji in the label: an
/// emoji sits after the column Windows keeps for icons and ticks, leaving that column empty and the row wide (Andy,
/// 2026-12-09).
pub fn menu_icon(id: &str) -> Option<&'static [u8]> {
    match id {
        MENU_SHOW => Some(tray_png!("show")),
        MENU_RECALL => Some(tray_png!("recall")),
        MENU_STAY => Some(tray_png!("stay")),
        MENU_REC_START => Some(tray_png!("recording_start")),
        MENU_REC_PAUSE => Some(tray_png!("recording_pause")),
        MENU_REC_RESUME => Some(tray_png!("recording_resume")),
        MENU_REC_STOP => Some(tray_png!("recording_stop")),
        MENU_END_SESSION => Some(tray_png!("end_session")),
        MENU_HANG_UP => Some(tray_png!("hang_up")),
        MENU_QUIT => Some(tray_png!("quit")),
        _ => None,
    }
}

/// Mute shows what the item will do, as Hang Up does: a crossed mic to mute, a plain one to unmute.
pub fn mute_icon(user_muted: bool) -> &'static [u8] {
    if user_muted {
        tray_png!("unmute")
    } else {
        tray_png!("mute")
    }
}

/// A status choice's image: the same dot in each status's colour (green, amber, grey), filled for the status you are in
/// and a ring for the others, as in other chat apps. There is no tick on an image item.
pub fn status_icon(status: crate::status::Status, selected: bool) -> &'static [u8] {
    use crate::status::Status;
    match (status, selected) {
        (Status::Online, true) => tray_png!("status_online"),
        (Status::Online, false) => tray_png!("status_online_ring"),
        (Status::Away, true) => tray_png!("status_away"),
        (Status::Away, false) => tray_png!("status_away_ring"),
        (Status::Offline, true) => tray_png!("status_offline"),
        (Status::Offline, false) => tray_png!("status_offline_ring"),
    }
}

/// The Recording row, for everyone at the table: a red dot while recording, an amber pause while paused, a grey ring
/// when nothing is recording. The DM's row is a submenu of controls; a player's is a plain, greyed-out line.
pub fn recording_icon(indicator: Indicator) -> &'static [u8] {
    match indicator {
        Indicator::Recording => tray_png!("recording_on"),
        Indicator::Paused => tray_png!("recording_paused"),
        Indicator::None => tray_png!("recording_off"),
    }
}

pub fn recording_label(indicator: Indicator) -> &'static str {
    match indicator {
        Indicator::Recording => "Recording",
        Indicator::Paused => "Recording paused",
        Indicator::None => "Not recording",
    }
}

/// The DM's Recording submenu: there while the DM is in voice, and for as long as a recording is open. "End
/// Session" joins it once a recording has stopped.
pub fn recording_entries(indicator: Indicator, in_voice: bool, stopped: bool) -> Vec<MenuEntry> {
    let entry = |id, label| MenuEntry {
        id,
        label,
        enabled: true,
    };
    match indicator {
        Indicator::None if !in_voice => Vec::new(),
        Indicator::None => {
            let mut entries = vec![entry(MENU_REC_START, "Start recording")];
            if stopped {
                entries.push(entry(MENU_END_SESSION, "End Session"));
            }
            entries
        }
        Indicator::Recording => vec![
            entry(MENU_REC_PAUSE, "Pause recording"),
            entry(MENU_REC_STOP, "Stop recording"),
        ],
        Indicator::Paused => vec![
            entry(MENU_REC_RESUME, "Resume recording"),
            entry(MENU_REC_STOP, "Stop recording"),
        ],
    }
}

/// "Hang Up", shown while in voice. The DM's is greyed while a recording is open: they stop it first.
pub fn voice_entries(indicator: Indicator, in_voice: bool, dm: bool) -> Vec<MenuEntry> {
    if !in_voice {
        return Vec::new();
    }
    vec![MenuEntry {
        id: MENU_HANG_UP,
        label: "Hang Up",
        enabled: !dm || indicator == Indicator::None,
    }]
}

fn build_menu(app: &tauri::AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use crate::status::Status;
    use tauri::menu::{IconMenuItem, Menu, PredefinedMenuItem, Submenu};
    use tauri::Manager;

    let status = crate::status_commands::current(app);
    let spec = menu_spec_with_recall(
        status,
        app.state::<crate::mic_gate::MicGate>().user_muted(),
        app.state::<crate::recall::RecallAvailable>().get(),
    );
    let image = |png: Option<&[u8]>| png.and_then(|b| tauri::image::Image::from_bytes(b).ok());
    let down = app
        .state::<std::sync::Mutex<crate::session::TrayModel>>()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .down();
    let plain = |id: &str, label: &str, enabled: bool| {
        IconMenuItem::with_id(
            app,
            id,
            label,
            enabled && item_usable(id, down),
            image(menu_icon(id)),
            None::<&str>,
        )
    };
    let show = plain(MENU_SHOW, "Show VTT Chat", true)?;
    let choice = |id: &str, label: &str, mine: Status| {
        IconMenuItem::with_id(
            app,
            id,
            label,
            item_usable(id, down),
            image(Some(status_icon(mine, status == mine))),
            None::<&str>,
        )
    };
    let online = choice(MENU_ONLINE, "Online", Status::Online)?;
    let away = choice(MENU_AWAY, "Away", Status::Away)?;
    let offline = choice(MENU_OFFLINE, "Offline", Status::Offline)?;
    let joining = crate::status_commands::connecting();
    let label = match status {
        _ if joining => "Status: Connecting…",
        Status::Online => "Status: Online",
        Status::Away => "Status: Away",
        Status::Offline if crate::status_commands::voice_problem().is_some() => {
            "Status: Offline (voice did not connect)"
        }
        Status::Offline => "Status: Offline",
    };
    let status_menu = Submenu::new_with_icon(
        app,
        label,
        item_usable(MENU_ONLINE, down),
        image(Some(status_icon(
            if joining { Status::Away } else { status },
            true,
        ))),
    )?;
    status_menu.append(&online)?;
    status_menu.append(&away)?;
    status_menu.append(&offline)?;
    let mute = IconMenuItem::with_id(
        app,
        MENU_TOGGLE_MUTE,
        spec.mute_label,
        // Closing the microphone always works; opening it waits for the server (as for the hotkey).
        !down || !app.state::<crate::mic_gate::MicGate>().user_muted(),
        image(Some(mute_icon(
            app.state::<crate::mic_gate::MicGate>().user_muted(),
        ))),
        None::<&str>,
    )?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = plain(MENU_QUIT, "Quit", true)?;

    let menu = Menu::new(app)?;
    if crate::table_watch::warned(app) {
        let stay = plain(MENU_STAY, "Stay connected", true)?;
        menu.append(&stay)?;
    }
    menu.append(&show)?;
    if spec.recall {
        let recall = plain(MENU_RECALL, "Recall…", true)?;
        menu.append(&recall)?;
    }
    menu.append(&status_menu)?;
    let (connected, indicator) = {
        let model = app.state::<std::sync::Mutex<crate::session::TrayModel>>();
        let model = model.lock().unwrap_or_else(|e| e.into_inner());
        (model.connected(), model.indicator())
    };
    let dm = connected && crate::soundboard::is_dm(app);
    let in_voice = app
        .state::<rust_livekit::SharedClient>()
        .lock()
        .unwrap()
        .is_some();
    let entries = if dm {
        recording_entries(
            indicator,
            in_voice,
            crate::table_watch::session_stopped(app),
        )
    } else {
        Vec::new()
    };
    if !entries.is_empty() {
        let recording = Submenu::new_with_icon(
            app,
            recording_label(indicator),
            item_usable(MENU_REC_START, down),
            image(Some(recording_icon(indicator))),
        )?;
        for entry in entries {
            recording.append(&plain(entry.id, entry.label, entry.enabled)?)?;
        }
        menu.append(&recording)?;
    } else if connected {
        // A player, or a DM with nothing to control yet: the state, so no one has to ask whether it is on.
        menu.append(&IconMenuItem::with_id(
            app,
            "recording_state",
            recording_label(indicator),
            false,
            image(Some(recording_icon(indicator))),
            None::<&str>,
        )?)?;
    }
    for entry in voice_entries(indicator, in_voice, dm) {
        menu.append(&plain(entry.id, entry.label, entry.enabled)?)?;
    }
    if spec.mute_shown {
        menu.append(&mute)?;
    }
    menu.append(&separator)?;
    menu.append(&quit)?;
    Ok(menu)
}

/// Rebuilds the menu from the current status and mute. Cheap, and only called when one of them changes.
pub fn refresh_menu(app: &tauri::AppHandle) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Ok(menu) = build_menu(app) {
            let _ = tray.set_menu(Some(menu));
        }
    }
}

/// Creates the tray icon (disconnected until the session says otherwise) with a menu: show the window,
/// the status (Online, Away, Offline), mute or unmute, and quit. Muting from the tray works without any
/// panel.
pub fn install(app: &tauri::AppHandle) -> tauri::Result<()> {
    use tauri::tray::TrayIconBuilder;

    let menu = build_menu(app)?;
    let state = TrayState::Disconnected;
    TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon_image_with(state, false, false))
        .tooltip(state.tooltip())
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            MENU_TOGGLE_MUTE => {
                crate::hotkeys::dispatch(app, crate::hotkeys::HotkeyAction::ToggleMute)
            }
            MENU_SHOW => {
                let _ = crate::windows::open_main(app);
            }
            MENU_RECALL => crate::recall::open(app),
            MENU_ONLINE => {
                crate::status_commands::apply_from_menu(app, crate::status::Status::Online)
            }
            MENU_AWAY => crate::status_commands::apply_from_menu(app, crate::status::Status::Away),
            MENU_OFFLINE => {
                crate::status_commands::apply_from_menu(app, crate::status::Status::Offline)
            }
            MENU_STAY => crate::table_watch::stay(app),
            MENU_REC_START => crate::table_watch::record(app, "start"),
            MENU_REC_PAUSE => crate::table_watch::record(app, "pause"),
            MENU_REC_RESUME => crate::table_watch::record(app, "resume"),
            MENU_REC_STOP => crate::table_watch::record(app, "stop"),
            MENU_HANG_UP => {
                crate::status_commands::apply_from_menu(app, crate::status::Status::Offline)
            }
            MENU_END_SESSION => {
                if let Err(err) = crate::table_watch::end_session(app) {
                    eprintln!("[src-tauri] could not end the session: {err}");
                }
            }
            MENU_QUIT => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let _ = crate::windows::open_main(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

fn icon_image_with(state: TrayState, muted: bool, unread: bool) -> tauri::image::Image<'static> {
    tauri::image::Image::new_owned(render_icon_with(state, muted, unread), ICON_SIZE, ICON_SIZE)
}

/// Updates the tray icon and tooltip. A no-op until the tray exists (headless test builds).
pub fn apply(app: &tauri::AppHandle, state: TrayState, muted: bool, unread: u32) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_icon(Some(icon_image_with(state, muted, unread > 0)));
        let _ = tray.set_tooltip(Some(tooltip_for(state, muted, unread)));
    }
}

/// The tooltip: the state, whether you are muted, and the unread count when there is one.
pub fn tooltip_for(state: TrayState, muted: bool, unread: u32) -> String {
    let mut text = state.tooltip().to_string();
    if muted {
        text.push_str(", muted");
    }
    if unread > 0 {
        text.push_str(&format!(" · {unread} unread"));
    }
    text
}

#[cfg(test)]
#[path = "../test/tray.rs"]
mod tests;
