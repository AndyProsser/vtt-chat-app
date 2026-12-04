//! The help guides in the desktop app (0.7.2). The server holds the guides as Markdown (`/help`); the app downloads the
//! page for your role and draws it itself, so the window still shows only the app's own pages and each server's guide
//! matches its version. Pictures come down with it as data URLs (the page's CSP allows no remote images). The last copy
//! fetched is kept per server, and shown if the server cannot be reached.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::account::AccountClient;
use crate::account_commands::AccountState;

/// The most pictures one guide may pull, and the largest one: a wrong server must not fill memory.
const MAX_IMAGES: usize = 60;

/// The Markdown file for a guide the desktop shows (Player, DM and the install guide). The Operator guide is unlisted and lives in the browser.
pub fn guide_file(guide: &str) -> Option<&'static str> {
    match guide {
        "player" => Some("PLAYER-GUIDE.md"),
        "dm" => Some("DM-GUIDE.md"),
        "install" => Some("INSTALLING-THE-APP.md"),
        _ => None,
    }
}

/// The pictures a guide uses (`../images/...`, as it writes them), each once, in order. Only plain picture files under
/// `images/`: a path that climbs out, or another kind of file, is left out.
pub fn image_paths(markdown: &str) -> Vec<String> {
    const PREFIX: &str = "../images/";
    let mut found: Vec<String> = Vec::new();
    let mut rest = markdown;
    while let Some(at) = rest.find(PREFIX) {
        let tail = &rest[at..];
        let end = tail
            .find(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '/' | '.' | '-' | '_')))
            .unwrap_or(tail.len());
        let path = &tail[..end];
        let inside = &path[PREFIX.len()..];
        let is_picture = ["png", "jpg", "jpeg", "gif", "webp"]
            .iter()
            .any(|ext| inside.to_ascii_lowercase().ends_with(&format!(".{ext}")));
        if is_picture && !inside.contains("..") && !found.iter().any(|p| p == path) {
            found.push(path.to_string());
        }
        rest = &tail[PREFIX.len()..];
    }
    found.truncate(MAX_IMAGES);
    found
}

pub fn data_url(mime: &str, bytes: &[u8]) -> String {
    format!(
        "data:{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    )
}

/// A file name for the kept copy: per server and guide, with nothing from the address that is not a safe file character.
pub fn cache_name(server: &str, guide: &str) -> String {
    let host: String = server
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect();
    format!("{host}-{guide}.json")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Kept {
    text: String,
    images: HashMap<String, String>,
}

#[derive(Debug, Serialize)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum HelpResult {
    /// The guide, with its pictures (by the path the guide writes them as). `from_cache`: the server could not be reached
    /// and this is the last copy that was downloaded.
    Ready {
        text: String,
        images: HashMap<String, String>,
        from_cache: bool,
    },
    /// The server answered but has no guides (an older version).
    Missing,
    /// Nothing could be shown: no server, not reachable, and no kept copy.
    Failed,
}

fn kept_path(dir: &Path, server: &str, guide: &str) -> PathBuf {
    dir.join("help").join(cache_name(server, guide))
}

fn read_kept(dir: &Path, server: &str, guide: &str) -> Option<Kept> {
    serde_json::from_slice(&std::fs::read(kept_path(dir, server, guide)).ok()?).ok()
}

fn write_kept(dir: &Path, server: &str, guide: &str, kept: &Kept) {
    let path = kept_path(dir, server, guide);
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(bytes) = serde_json::to_vec(kept) {
        let _ = std::fs::write(path, bytes);
    }
}

/// Downloads a guide and its pictures. `Ok(None)`: the server has no guides.
async fn download(client: &AccountClient, file: &str) -> Result<Option<Kept>, ()> {
    let Some((_, body)) = client
        .fetch_public(&format!("/help/guides/{file}"))
        .await
        .map_err(|_| ())?
    else {
        return Ok(None);
    };
    let text = String::from_utf8(body).map_err(|_| ())?;
    let mut images = HashMap::new();
    // A budget across all pictures, so a hostile server cannot make the app hold gigabytes in the kept copy.
    let mut budget: usize = 32 * 1024 * 1024;
    for path in image_paths(&text) {
        // A picture that will not come is left out; the guide reads fine without it.
        let served = format!("/help/{}", &path["../".len()..]);
        if let Ok(Some((mime, bytes))) = client.fetch_public(&served).await {
            if mime.starts_with("image/") && bytes.len() <= budget {
                budget -= bytes.len();
                images.insert(path, data_url(&mime, &bytes));
            }
        }
    }
    Ok(Some(Kept { text, images }))
}

/// The guide for a role: from the server if it can be reached, else the last copy kept for that server.
#[tauri::command]
pub async fn help_fetch(
    app: AppHandle,
    accounts: State<'_, AccountState>,
    guide: String,
) -> Result<HelpResult, ()> {
    let Some(file) = guide_file(&guide) else {
        return Ok(HelpResult::Failed);
    };
    let Some(server) = accounts.server().await else {
        return Ok(HelpResult::Failed);
    };
    let dir = crate::account::data_dir(&app);
    match download(&AccountClient::new(&server), file).await {
        Ok(Some(kept)) => {
            if let Some(dir) = &dir {
                write_kept(dir, &server, &guide, &kept);
            }
            Ok(HelpResult::Ready {
                text: kept.text,
                images: kept.images,
                from_cache: false,
            })
        }
        Ok(None) => Ok(HelpResult::Missing),
        Err(()) => Ok(dir.and_then(|d| read_kept(&d, &server, &guide)).map_or(
            HelpResult::Failed,
            |kept| HelpResult::Ready {
                text: kept.text,
                images: kept.images,
                from_cache: true,
            },
        )),
    }
}

#[cfg(test)]
#[path = "../test/help.rs"]
mod tests;
