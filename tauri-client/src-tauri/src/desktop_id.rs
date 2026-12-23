//! The name the desktop knows this app by.
//!
//! The portal refuses a program it cannot name: the app id has to match a desktop file, `<id>.desktop`. An AppImage
//! has none and a package's is called after the product, so the app writes its own, hidden from the app grid.

use std::io;
use std::path::Path;

pub const APP_ID: &str = "app.vttchat.desktop";

/// The desktop file's text for a program at `exec`.
pub fn entry(exec: &str) -> String {
    // The Exec key is quoted first, then escaped again as a string value, so one `"` ends up as `\\"`.
    let mut quoted = String::new();
    for c in exec.chars() {
        match c {
            '"' | '`' | '$' => quoted.extend(['\\', '\\', c]),
            '\\' => quoted.push_str(r"\\\\"),
            '%' => quoted.push_str("%%"),
            _ => quoted.push(c),
        }
    }
    format!(
        "[Desktop Entry]\nType=Application\nName=VTT Chat\nExec=\"{quoted}\"\n\
         Icon=vtt-chat-app\nTerminal=false\nNoDisplay=true\n"
    )
}

/// Writes the file under `data_dir` (`~/.local/share`), leaving an unchanged one alone.
pub fn write(data_dir: &Path, exec: &str) -> io::Result<()> {
    put(data_dir, entry(exec))
}

/// The same entry, listed like any app: GNOME Settings only offers to change the keys of an app it lists.
pub fn write_shown(data_dir: &Path, exec: &str) -> io::Result<()> {
    put(data_dir, entry(exec).replace("NoDisplay=true\n", ""))
}

fn put(data_dir: &Path, text: String) -> io::Result<()> {
    let dir = data_dir.join("applications");
    let path = dir.join(format!("{APP_ID}.desktop"));
    if std::fs::read_to_string(&path).is_ok_and(|old| old == text) {
        return Ok(());
    }
    std::fs::create_dir_all(dir)?;
    std::fs::write(path, text)
}

#[cfg(test)]
#[path = "../test/desktop_id.rs"]
mod tests;
