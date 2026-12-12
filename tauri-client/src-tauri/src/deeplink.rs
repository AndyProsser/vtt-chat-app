//! `vtt-chat://connect?server=<enc>&code=<long token | ABCD-2345>` — the join page's "Open the app" link. It only
//! *pre-fills* Settings (server address and, optionally, a connect code); it never signs in or
//! connects by itself, so a link from a stranger cannot do anything the user did not then confirm
//! (docs/architecture/JOIN-FLOW.md, APP-SIGN-IN.md).

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::account::{normalise_link_code, normalise_server};

pub const SCHEME: &str = "vtt-chat";
pub const CONNECT_EVENT: &str = "deeplink:connect";

/// What a connect link carries: the server, and a one-time credential if present: either a short link
/// code in display form (`ABCD-2345`) or a long single-use token, unchanged.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ConnectLink {
    pub server: String,
    pub code: Option<String>,
}

/// A long link token as the join page's deep link carries it (43 base64url characters today): only
/// `[A-Za-z0-9_-]`, 20–128 long, passed through unchanged (case matters, nothing is stripped).
fn long_link_token(raw: &str) -> Option<String> {
    let ok = (20..=128).contains(&raw.len())
        && raw
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    ok.then(|| raw.to_string())
}

/// A well-formed connect link to an http(s) server. A `code` that is present but is neither a short
/// code nor a long token voids the whole link.
pub fn connect_from_link(link: &str) -> Option<ConnectLink> {
    let url = url::Url::parse(link).ok()?;
    if url.scheme() != SCHEME || url.host_str() != Some("connect") {
        return None;
    }
    let server = url.query_pairs().find(|(k, _)| k == "server")?.1;
    let server = normalise_server(&server).ok()?;
    let code = match url.query_pairs().find(|(k, _)| k == "code") {
        None => None,
        Some((_, raw)) => Some(match normalise_link_code(&raw) {
            Some(plain) => format!("{}-{}", &plain[..4], &plain[4..]),
            None => long_link_token(&raw)?,
        }),
    };
    Some(ConnectLink { server, code })
}

/// A link that arrived before the main window could take it (it asks for it once it has loaded).
#[derive(Default)]
pub struct PendingConnect(Mutex<Option<ConnectLink>>);

/// Handles links the OS passed us (first launch, or a second launch forwarded to this instance):
/// remembers the link, brings up the main window (sign-in lives there, not in a second window) and
/// tells it. The main window then connects with the code by itself when the app is signed out.
pub fn handle(app: &AppHandle, links: impl IntoIterator<Item = String>) {
    let Some(link) = links.into_iter().find_map(|l| connect_from_link(&l)) else {
        return;
    };
    *app.state::<PendingConnect>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = Some(link.clone());
    if let Err(err) = crate::windows::open_main(app) {
        eprintln!("[src-tauri] could not open the main window for a connect link: {err}");
    }
    let _ = app.emit(CONNECT_EVENT, link);
}

/// The main window asks for the link that opened it (once).
#[tauri::command]
pub fn take_pending_connect(app: AppHandle) -> Option<ConnectLink> {
    app.state::<PendingConnect>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
}

#[cfg(test)]
#[path = "../test/deeplink.rs"]
mod tests;
