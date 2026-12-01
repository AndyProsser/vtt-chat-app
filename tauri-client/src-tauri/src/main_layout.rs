//! Where the main window opens. It is a narrow chat column that should fill the screen from top to bottom
//! with a little air at both ends, whatever the resolution, scale factor, taskbar, dock or menu bar.
//! The operating system tells us the **usable** area of the monitor (the work area: the screen minus the
//! taskbar, menu bar and panels it knows about); this module turns that into a size and position.
//!
//! All numbers here are logical pixels, so they scale with the display.

/// The default width of the main window.
pub const WIDTH: f64 = 600.0;
/// The narrowest it is ever opened at (a small screen).
const MIN_WIDTH: f64 = 380.0;
/// Air left above and below the window, inside the usable area.
const BUFFER: f64 = 50.0;
/// Linux on Wayland cannot report the top bar or a dock, so the whole screen looks usable. Assume a
/// GNOME-style bar on top (which the 50 px buffer already clears) and make the bottom buffer large enough
/// for a bottom dock.
const UNKNOWN_BOTTOM_BUFFER: f64 = 120.0;
/// Never opened shorter or taller than this, however small or large the screen.
const MIN_HEIGHT: f64 = 480.0;
const MAX_HEIGHT: f64 = 1400.0;
/// Bump this when the default changes and old remembered sizes should be dropped once.
pub const LAYOUT_VERSION: u32 = 3;

/// A rectangle in logical pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// The window's size (inner, i.e. without its title bar) and top-left position for a work area.
/// `bars_unknown` is true when the system gave no hint of any taskbar or panel (the work area is the
/// whole monitor on Linux).
pub fn default_rect(area: Rect, bars_unknown: bool) -> Rect {
    let bottom = if bars_unknown {
        UNKNOWN_BOTTOM_BUFFER
    } else {
        BUFFER
    };
    let free = (area.h - BUFFER - bottom).max(0.0);
    // Prefer the full free height, but keep a usable window on a very small screen and a sane one on a huge one.
    let height = free.clamp(MIN_HEIGHT.min(area.h), MAX_HEIGHT);
    let width = WIDTH.min((area.w * 0.9).max(MIN_WIDTH.min(area.w)));
    Rect {
        x: area.x + (area.w - width) / 2.0,
        y: area.y + BUFFER + (free - height).max(0.0) / 2.0,
        w: width,
        h: height,
    }
}

/// Whether a remembered window position can be kept: it lies inside the usable area with its title bar
/// reachable. A window left from a monitor that is gone, or from before the screen resolution changed, fails.
pub fn fits(outer: Rect, area: Rect) -> bool {
    let slack = 1.0; // rounding between logical and physical pixels
    outer.x >= area.x - slack
        && outer.y >= area.y - slack
        && outer.x + outer.w <= area.x + area.w + slack
        && outer.y + outer.h <= area.y + area.h + slack
        && outer.w >= MIN_WIDTH - slack
}

#[cfg(test)]
#[path = "../test/main_layout.rs"]
mod tests;
