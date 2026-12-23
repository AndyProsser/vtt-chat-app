//! Panel windows: small local React pages, created when opened and destroyed when closed.
//!
//! Hidden is the default and costs nothing: no window exists while a panel is closed, so there is
//! no webview, no timer and no animation running (CLAUDE.md §2 principle 5, §8.1). Audio and the
//! consent flow never depend on a panel being open. A panel opens centred over the main window
//! (a transient child, so Wayland places it too), sized to fit the monitor it is on.

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

/// Which panel, its window title and its default size (logical pixels).
pub struct Panel {
    pub name: &'static str,
    pub title: &'static str,
    pub size: (f64, f64),
}

pub const PANELS: &[Panel] = &[
    Panel {
        name: "settings",
        title: "Settings — VTT Chat",
        size: (400.0, 900.0),
    },
    Panel {
        name: "handouts",
        title: "Handouts — VTT Chat",
        size: (520.0, 700.0),
    },
    Panel {
        name: "history",
        title: "Session history — VTT Chat",
        size: (520.0, 700.0),
    },
    Panel {
        name: "inventory",
        title: "Party inventory — VTT Chat",
        size: (520.0, 700.0),
    },
    Panel {
        name: "campaign",
        title: "Campaign — VTT Chat",
        size: (520.0, 700.0),
    },
    Panel {
        name: "help",
        title: "Help — VTT Chat",
        size: (560.0, 760.0),
    },
    Panel {
        name: "soundboard",
        title: "Soundboard — VTT Chat",
        size: (520.0, 560.0),
    },
    // Recall (0.8.0): the DM's search over the campaign's memory, opened mid-session. Roomy on purpose: results are
    // quoted passages with Markdown, and Andy found 440 x 560 cramped on first use (2026-12-06).
    Panel {
        name: "recall",
        title: "Recall — VTT Chat",
        size: (640.0, 820.0),
    },
    // Lore Import: the DM's sources, builds and the suggestions to review. Its own window, like Recall, so the
    // Notes tab is only notes.
    Panel {
        name: "lore",
        title: "Lore Import — VTT Chat",
        size: (560.0, 820.0),
    },
    // The memory map (0.9.5): the DM's campaign as a graph. Wide, and often on a second screen.
    Panel {
        name: "map",
        title: "Memory map — VTT Chat",
        size: (900.0, 720.0),
    },
];

pub const MAIN_LABEL: &str = "main";

/// Shows the one main window, creating it if needed. It holds everything used during play (rail,
/// chat, mute, record state); the panels above are for occasional tasks only.
pub fn open_main(app: &AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(MAIN_LABEL) {
        let _ = window.unminimize();
        window.show().map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
        return Ok(());
    }
    let mut builder =
        WebviewWindowBuilder::new(app, MAIN_LABEL, WebviewUrl::App("index.html#main".into()))
            .title("VTT Chat")
            .visible(false)
            .inner_size(crate::main_layout::WIDTH, 720.0)
            .min_inner_size(380.0, 420.0);
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone()).map_err(|e| e.to_string())?;
    }
    let window = builder.build().map_err(|e| e.to_string())?;
    crate::spellcheck::enable(&window);
    place_main(app, &window);
    show_when_ready(window);
    Ok(())
}

/// Whether the show-or-hide key should hide the window rather than bring it forward: only when it is in front.
fn toggle_hides(visible: bool, minimised: bool, focused: bool) -> bool {
    visible && !minimised && focused
}

/// The show-or-hide key. Hiding closes the window, as its close button does; the app stays in the tray.
pub fn toggle_main(app: &AppHandle) -> Result<(), String> {
    match app.get_webview_window(MAIN_LABEL) {
        Some(window)
            if toggle_hides(
                window.is_visible().unwrap_or(false),
                window.is_minimized().unwrap_or(false),
                window.is_focused().unwrap_or(false),
            ) =>
        {
            window.close().map_err(|e| e.to_string())
        }
        _ => open_main(app),
    }
}

/// What the main window has to fit into: the monitor's usable area and its scale.
struct Screen {
    area: crate::main_layout::Rect,
    bars_unknown: bool,
    scale: f64,
}

fn main_screen(app: &AppHandle, window: &tauri::WebviewWindow) -> Option<Screen> {
    use crate::main_layout::Rect;
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| app.primary_monitor().ok().flatten())
        // Wayland reports no monitor for a window that is not showing yet. The compositor opens a new window on
        // the monitor the pointer is on, so size it for that one (then it can centre the window itself).
        .or_else(|| {
            let p = app.cursor_position().ok()?;
            app.monitor_from_point(p.x, p.y).ok().flatten()
        })
        .or_else(|| app.available_monitors().ok()?.into_iter().next())?;
    let scale = monitor.scale_factor();
    let work = monitor.work_area();
    Some(Screen {
        area: Rect {
            x: work.position.x as f64 / scale,
            y: work.position.y as f64 / scale,
            w: work.size.width as f64 / scale,
            h: work.size.height as f64 / scale,
        },
        // On Linux the work area equals the monitor when the system cannot report its panels (Wayland).
        bars_unknown: cfg!(target_os = "linux") && work.size == *monitor.size(),
        scale,
    })
}

fn outer_rect(window: &tauri::WebviewWindow, scale: f64) -> Option<crate::main_layout::Rect> {
    let (p, s) = (window.outer_position().ok()?, window.outer_size().ok()?);
    Some(crate::main_layout::Rect {
        x: p.x as f64 / scale,
        y: p.y as f64 / scale,
        w: s.width as f64 / scale,
        h: s.height as f64 / scale,
    })
}

/// A short record of what the layout code saw and did, kept in the app's data folder
/// (`window-layout.log`) so a window that opens in the wrong place can be diagnosed from real numbers.
fn layout_log(app: &AppHandle, line: &str) {
    use std::io::Write;
    if let Some(dir) = crate::account::data_dir(app) {
        let _ = std::fs::create_dir_all(&dir);
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(dir.join("window-layout.log"))
        {
            let _ = writeln!(f, "{line}");
        }
    }
}

/// Puts the main window at its default size and position for `screen`: 600 wide, the usable height less the
/// buffer at each end, centred. Position first, then size (moving a window onto a monitor with a different scale
/// can resize it), then a read-back to correct for the title bar and borders.
fn apply_default(app: &AppHandle, window: &tauri::WebviewWindow, screen: &Screen) {
    use crate::main_layout::default_rect;
    let want = default_rect(screen.area, screen.bars_unknown);
    // A restored maximised or full-screen state would swallow the size below.
    let _ = window.unmaximize();
    let _ = window.set_fullscreen(false);
    // Wayland: the compositor owns placement. A position request is at best ignored and here it was seen to push
    // the window to another monitor, so on Linux only the size is requested.
    #[cfg(not(target_os = "linux"))]
    let _ = window.set_position(tauri::LogicalPosition::new(want.x, want.y));
    // `want` is the whole visible window. The outer size the system reports includes invisible shadow margins on
    // Linux (client-side decorations), so the title bar is the height difference minus the width difference.
    let (mut extra_w, mut extra_h) = (0.0, 0.0);
    if let (Ok(o), Ok(i)) = (window.outer_size(), window.inner_size()) {
        extra_w = (o.width as f64 - i.width as f64) / screen.scale;
        extra_h = (o.height as f64 - i.height as f64) / screen.scale;
    }
    #[cfg(target_os = "linux")]
    let (extra_w, extra_h) = (0.0, (extra_h - extra_w).max(0.0));
    layout_log(
        app,
        &format!("sizing: want {want:?}, decoration extra w {extra_w} h {extra_h}"),
    );
    let _ = window.set_size(tauri::LogicalSize::new(
        (want.w - extra_w).max(300.0),
        (want.h - extra_h).max(300.0),
    ));
    // Elsewhere, read back and correct once if the system gave a different size.
    #[cfg(not(target_os = "linux"))]
    if let Some(got) = outer_rect(window, screen.scale) {
        let (dw, dh) = (want.w - got.w, want.h - got.h);
        if dw.abs() > 2.0 || dh.abs() > 2.0 {
            if let Ok(inner) = window.inner_size() {
                let _ = window.set_size(tauri::LogicalSize::new(
                    (inner.width as f64 / screen.scale + dw).max(300.0),
                    (inner.height as f64 / screen.scale + dh).max(300.0),
                ));
            }
        }
    }
    layout_log(
        app,
        &format!(
            "applied default: want {want:?}, now {:?} inner {:?}",
            outer_rect(window, screen.scale),
            window.inner_size().ok()
        ),
    );
}

/// Decides, when the main window is created, whether to keep where the window-state plugin put it (the player's
/// own size and position, if still on screen and saved under the current layout version) or apply the default.
fn place_main(app: &AppHandle, window: &tauri::WebviewWindow) {
    use crate::main_layout::{fits, LAYOUT_VERSION};
    let Some(screen) = main_screen(app, window) else {
        layout_log(
            app,
            "no monitor reported; left the window where the system put it",
        );
        return;
    };
    let current = outer_rect(window, screen.scale);
    let version_file = crate::account::data_dir(app).map(|d| d.join("window-layout.json"));
    let saved_version = version_file
        .as_ref()
        .and_then(|f| std::fs::read_to_string(f).ok())
        .and_then(|t| t.trim().parse::<u32>().ok());
    layout_log(
        app,
        &format!(
            "open: usable area {:?}, scale {}, bars unknown {}, window {current:?}, saved layout {saved_version:?}",
            screen.area, screen.scale, screen.bars_unknown
        ),
    );
    // On Linux nothing is remembered (see `window_state_flags`), so the default is always applied.
    let remembers = !cfg!(target_os = "linux");
    if remembers
        && saved_version == Some(LAYOUT_VERSION)
        && current.is_some_and(|c| fits(c, screen.area))
    {
        layout_log(app, "kept the remembered placement");
        return;
    }
    apply_default(app, window, &screen);
    if let Some(file) = version_file {
        let _ = std::fs::write(file, LAYOUT_VERSION.to_string());
    }
}

/// Called once the page has painted and the window is showing: the system may have moved or resized it while
/// it was being shown (a different scale on another monitor, say). If it no longer fits, apply the default again.
fn verify_main(app: AppHandle, window: tauri::WebviewWindow) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        let Some(screen) = main_screen(&app, &window) else {
            return;
        };
        let now = outer_rect(&window, screen.scale);
        layout_log(
            &app,
            &format!(
                "after show: window {now:?}, monitor {:?}, usable area {:?}",
                window
                    .current_monitor()
                    .ok()
                    .flatten()
                    .map(|m| m.name().cloned()),
                screen.area
            ),
        );
        // Linux/Wayland reports every window at (0,0), so only the size can be judged there.
        let wrong = now.is_some_and(|r| {
            if cfg!(target_os = "linux") {
                let want = crate::main_layout::default_rect(screen.area, screen.bars_unknown);
                // Wayland adds invisible shadow and title-bar space to the size it reports (about +52 wide,
                // +89 tall), so judge with that much allowance.
                r.h < want.h - 20.0 || r.h > want.h + 110.0 || r.w > want.w + 110.0
            } else {
                !crate::main_layout::fits(r, screen.area)
            }
        });
        if wrong {
            layout_log(
                &app,
                "it does not fit the usable area; applying the default again",
            );
            apply_default(&app, &window, &screen);
        }
    });
}

/// The window colour behind a page that is still loading; it matches the loading screen in index.html.
fn loading_colour(dark: bool) -> tauri::window::Color {
    if dark {
        tauri::window::Color(0x17, 0x14, 0x0f, 0xff)
    } else {
        tauri::window::Color(0xf4, 0xef, 0xe6, 0xff)
    }
}

/// How long a new window may stay hidden waiting for its page to say it has painted. If the page
/// never reports (a script error), the window appears anyway rather than staying invisible.
const READY_FALLBACK: std::time::Duration = std::time::Duration::from_millis(2500);

/// Windows are created hidden and shown by [`window_ready`] once the page has painted its first
/// frame, so nobody sees the blank webview that WebKit shows while it loads. The fallback timer
/// guarantees a window always appears.
fn show_when_ready(window: tauri::WebviewWindow) {
    crate::spellcheck::enable(&window);
    opened_at()
        .lock()
        .unwrap()
        .insert(window.label().to_string(), std::time::Instant::now());
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(READY_FALLBACK).await;
        if !window.is_visible().unwrap_or(true) {
            eprintln!(
                "[src-tauri] {} did not report ready in time; showing it anyway",
                window.label()
            );
            let _ = window.show();
        }
    });
}

fn opened_at() -> &'static std::sync::Mutex<std::collections::HashMap<String, std::time::Instant>> {
    static OPENED: std::sync::OnceLock<
        std::sync::Mutex<std::collections::HashMap<String, std::time::Instant>>,
    > = std::sync::OnceLock::new();
    OPENED.get_or_init(Default::default)
}

/// Called by a page after its first paint: shows (and focuses) the calling window.
#[tauri::command]
pub fn window_ready(window: tauri::WebviewWindow) -> Result<(), String> {
    if let Some(started) = opened_at()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(window.label())
    {
        // How long a window takes from "create" to "first frame painted": the delay a player feels.
        eprintln!(
            "[windows] {} ready in {} ms",
            window.label(),
            started.elapsed().as_millis()
        );
    }
    window.show().map_err(|e| e.to_string())?;
    let _ = window.set_focus();
    if window.label() == MAIN_LABEL {
        verify_main(window.app_handle().clone(), window.clone());
    }
    Ok(())
}

/// The window size to ask for: the panel's own size, but at most 90% of the monitor's height and
/// 90% of its width, so a window never opens with its bottom edge off the screen.
fn fit_size(size: (f64, f64), screen: Option<(f64, f64)>) -> (f64, f64) {
    match screen {
        Some((w, h)) => (size.0.min(w * 0.9), size.1.min(h * 0.9)),
        None => size,
    }
}

pub fn panel(name: &str) -> Option<&'static Panel> {
    PANELS.iter().find(|p| p.name == name)
}

fn label(name: &str) -> String {
    format!("panel-{name}")
}

/// Shows the panel, creating it if needed. Unknown names are an error: the closed set is what the
/// capability file grants (`panel-*`).
pub fn open(app: &AppHandle, name: &str) -> Result<(), String> {
    let panel = panel(name).ok_or_else(|| format!("unknown panel: {name}"))?;
    open_page(app, &label(panel.name), panel.name, panel.title, panel.size)
}

/// Every panel window's label starts with this (`label()`); the main window's does not.
const PANEL_LABEL_PREFIX: &str = "panel-";

/// Closes every open panel window (settings, handouts, history, inventory, campaign, and the handout and
/// session windows) and leaves the main window alone. Switching campaign calls it: a panel shows one
/// campaign's data, so none may stay open across the switch.
pub fn close_all(app: &AppHandle) {
    for (label, window) in app.webview_windows() {
        if label.starts_with(PANEL_LABEL_PREFIX) {
            let _ = window.close();
        }
    }
}

/// Closes the panels and the main window.
pub fn close_every(app: &AppHandle) {
    close_all(app);
    if let Some(window) = app.get_webview_window(MAIN_LABEL) {
        let _ = window.close();
    }
}

/// Closes every open panel window (see `close_all`).
#[tauri::command]
pub async fn panel_close_all(app: AppHandle) -> Result<(), String> {
    close_all(&app);
    Ok(())
}

/// An id that is safe to put in a window label and a URL: letters, digits, dash and underscore only.
pub fn is_plain_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// A window for one handout: the main window's handout cards open it. Each handout gets its own
/// window, labelled by its id, so a second card clicked opens (or focuses) alongside the first
/// rather than replacing it — a DM can keep several handouts open next to notes or the edit view.
/// It opens at this default size; `handout_configure` (called once the page has read the handout)
/// shrinks it for a short text handout and sets the title.
pub fn open_handout(app: &AppHandle, id: &str) -> Result<(), String> {
    if !is_plain_id(id) {
        return Err("not a handout id".into());
    }
    open_page(
        app,
        &label(&format!("handout-{id}")),
        &format!("handout/{id}"),
        "Handout",
        (560.0, 720.0),
    )
}

/// A window for one recorded session's history (its tale, heroes, story and notes), opened from the History
/// list's pop-out button. Labelled by the recording's id, so opening the same session again focuses the first
/// window and a DM can keep several beside each other, as with handouts.
pub fn open_session(app: &AppHandle, id: &str, tab: Option<&str>) -> Result<(), String> {
    if !is_plain_id(id) {
        return Err("not a session id".into());
    }
    // The tab the pop-out button was pressed on, so the window opens on the same part.
    let route = match tab {
        Some(tab) if is_plain_id(tab) => format!("session/{id}/{tab}"),
        _ => format!("session/{id}"),
    };
    open_page(
        app,
        &label(&format!("session-{id}")),
        &route,
        "Session",
        (640.0, 760.0),
    )
}

/// `async` for the same reason as [`panel_open`].
#[tauri::command]
pub async fn session_view_open(
    app: AppHandle,
    id: String,
    tab: Option<String>,
) -> Result<(), String> {
    open_session(&app, &id, tab.as_deref())
}

/// Called by the session window once it has read the session: puts the session's name in the title bar.
#[tauri::command]
pub fn session_configure(window: tauri::WebviewWindow, title: String) -> Result<(), String> {
    window
        .set_title(&format!("Session — {title}"))
        .map_err(|e| e.to_string())
}

/// `async` for the same reason as [`panel_open`].
#[tauri::command]
pub async fn handout_view_open(app: AppHandle, id: String) -> Result<(), String> {
    open_handout(&app, &id)
}

/// Called by the handout window once it has read the handout: sets the title to the handout's own
/// name, and for a short text handout (`compact`) shrinks the window to fit instead of the default
/// size for a map, image or PDF.
#[tauri::command]
pub fn handout_configure(
    window: tauri::WebviewWindow,
    title: String,
    compact: bool,
) -> Result<(), String> {
    window
        .set_title(&format!("Handout — {title}"))
        .map_err(|e| e.to_string())?;
    if compact {
        // Wide enough that "Handout — <title>" rarely needs the title bar to truncate it, short
        // enough that a few lines of text don't leave the empty space a map or PDF needs (still
        // never under open_page's own floor, min_inner_size(260, 200)).
        window
            .set_size(tauri::LogicalSize::new(480.0, 260.0))
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn open_page(
    app: &AppHandle,
    label: &str,
    route: &str,
    title: &str,
    size: (f64, f64),
) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(label) {
        window.show().map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
        return Ok(());
    }
    let mut builder = WebviewWindowBuilder::new(
        app,
        label,
        WebviewUrl::App(format!("index.html#{route}").into()),
    )
    .title(title);
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone()).map_err(|e| e.to_string())?;
    }
    // Open over the main window, on the same monitor, and never taller or wider than that monitor.
    // Wayland ignores programmatic positions, so what places the window is the parent link (a
    // transient child is centred on its parent by the compositor); `center()` covers X11 and Windows.
    let main = app.get_webview_window(MAIN_LABEL);
    // Never taller or wider than the monitor the main window is on (see fit_size), so a long panel such as
    // Settings shrinks and scrolls only on a short screen.
    let screen = main
        .as_ref()
        .and_then(|m| m.current_monitor().ok().flatten())
        .map(|mon| {
            let scale = mon.scale_factor();
            (
                mon.size().width as f64 / scale,
                mon.size().height as f64 / scale,
            )
        });
    let size = fit_size(size, screen);
    if let Some(main) = &main {
        builder = builder.parent(main).map_err(|e| e.to_string())?;
    }
    // Shown at once, not after the first paint: a panel page takes a second or more to load, and a
    // window that appears after that pause feels like nothing happened. The page paints a loading
    // indicator the moment it can (index.html), and the window's own colour avoids a white flash.
    let dark = main
        .as_ref()
        .and_then(|m| m.theme().ok())
        .is_none_or(|t| t != tauri::Theme::Light);
    let window = builder
        .visible(true)
        .background_color(loading_colour(dark))
        .inner_size(size.0, size.1)
        .min_inner_size(260.0, 200.0)
        .center()
        .build()
        .map_err(|e| e.to_string())?;
    opened_at()
        .lock()
        .unwrap()
        .insert(window.label().to_string(), std::time::Instant::now());
    Ok(())
}

/// `async` on purpose. A synchronous command runs on the main thread inside WebView2's own message
/// callback, and creating another webview from there deadlocks on Windows (wry#583; Tauri documents it
/// on `WebviewWindowBuilder`): the popup never appears and the app stops answering every command, so
/// chat goes dead too (seen on Windows, 2026-11-17). An async command runs off the main thread, and the
/// builder hands the creation back to it.
#[tauri::command]
pub async fn panel_open(app: AppHandle, name: String) -> Result<(), String> {
    open(&app, &name)
}

#[cfg(test)]
#[path = "../test/windows.rs"]
mod tests;
