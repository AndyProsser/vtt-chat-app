//! Does this app's version fit the server's? The rule is VERSIONING-AND-DEPLOYMENT.md §1: client and
//! server must match on MAJOR.MINOR and may drift on PATCH, and a pre-release suffix (`-dev.N`, `-rc.N`)
//! is ignored. This is a warning for the player, never a gate: nothing here can stop the app.

use serde::Serialize;
use tauri::State;

use crate::account::{normalise_server, AccountClient};
use crate::account_commands::AccountState;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum VersionRelation {
    /// Same MAJOR.MINOR and same patch.
    Match,
    /// Same MAJOR.MINOR, different patch or pre-release: fine, no warning.
    PatchDiffers,
    /// The app's MAJOR.MINOR is behind the server's.
    AppOlder,
    /// The app's MAJOR.MINOR is ahead of the server's.
    AppNewer,
    /// Either version could not be read (an old server has no `/api/version`).
    Unknown,
}

/// `MAJOR.MINOR.PATCH` with an optional `v` prefix and any `-pre` / `+build` suffix; `None` if not that.
fn parse(version: &str) -> Option<(u64, u64, u64)> {
    let core = version.trim().trim_start_matches('v');
    let core = core.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let mut next = || -> Option<u64> {
        let part = parts.next()?;
        if part.is_empty() || !part.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        part.parse().ok()
    };
    let parsed = (next()?, next()?, next()?);
    parts.next().is_none().then_some(parsed)
}

/// Compares by MAJOR.MINOR. Pure, so every rule is a unit test.
pub fn compare_versions(app: &str, server: &str) -> VersionRelation {
    let (Some(a), Some(s)) = (parse(app), parse(server)) else {
        return VersionRelation::Unknown;
    };
    match (a.0, a.1).cmp(&(s.0, s.1)) {
        std::cmp::Ordering::Less => VersionRelation::AppOlder,
        std::cmp::Ordering::Greater => VersionRelation::AppNewer,
        std::cmp::Ordering::Equal if app.trim() == server.trim() => VersionRelation::Match,
        std::cmp::Ordering::Equal => VersionRelation::PatchDiffers,
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionCheck {
    pub app_version: String,
    pub server_version: Option<String>,
    pub relation: VersionRelation,
    /// What the server runs (`features` in its `/api/version`, protocol 7); `None` from an older server, which
    /// the app reads as "everything".
    pub features: Option<serde_json::Value>,
}

fn result(server_version: Option<String>, features: Option<serde_json::Value>) -> VersionCheck {
    let app_version = env!("CARGO_PKG_VERSION").to_string();
    let relation = server_version
        .as_deref()
        .map_or(VersionRelation::Unknown, |s| {
            compare_versions(&app_version, s)
        });
    VersionCheck {
        app_version,
        server_version,
        relation,
        features,
    }
}

/// Asks the server (the saved one, or `server` for the signed-out screen) for its version. Any failure
/// is `unknown`: this never returns an error.
#[tauri::command]
pub async fn server_version_check(
    accounts: State<'_, AccountState>,
    server: Option<String>,
) -> Result<VersionCheck, ()> {
    let target = match server.filter(|s| !s.trim().is_empty()) {
        Some(s) => normalise_server(&s).ok(),
        None => accounts.server().await,
    };
    let info = match target {
        Some(base) => AccountClient::new(&base).server_info().await,
        None => None,
    };
    let version = info
        .as_ref()
        .and_then(|body| body.get("version")?.as_str().map(str::to_string));
    let features = info.as_ref().and_then(|body| body.get("features").cloned());
    Ok(result(version, features))
}

#[cfg(test)]
#[path = "../test/version_check.rs"]
mod tests;
