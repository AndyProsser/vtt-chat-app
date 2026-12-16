//! Client updates. The app checks the server it is signed in to (`<server>/updates/latest.json`,
//! served from the operator's `UPDATES_DIR`) and installs a newer build **only when the player
//! clicks** — never mid-session on its own, because a restart drops them out of the room.
//!
//! What makes an update trustworthy is the **signature**, checked against the public key in
//! `tauri.conf.json`; the server and the transport are not trusted. That is why plain `http://` LAN
//! servers are allowed here (`dangerousInsecureTransportProtocol`): a forged update fails the
//! signature check. See docs/architecture/CLIENT-UPDATES.md.

use std::path::Path;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use tauri_plugin_updater::UpdaterExt;

use crate::account_commands::AccountState;
use crate::package_update::{self, InstallOutcome, Route};
use crate::supervisor::{CHILD_ENV, RESTART_EXIT_CODE};

/// Where a server publishes its client updates. Everyone reads the release feed; a player who opted in
/// to dev builds reads the dev feed, which the server keeps at the newer of the latest dev build and the
/// latest release (so they still move up to a release when one lands).
pub fn update_endpoint(server: &str, dev_builds: bool) -> String {
    let feed = if dev_builds {
        "dev/latest.json"
    } else {
        "latest.json"
    };
    format!("{}/updates/{feed}", server.trim_end_matches('/'))
}

/// Which updates this player wants. Releases only, unless they opt in to dev builds.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct UpdatePrefs {
    pub include_dev_builds: bool,
}

const PREFS_FILE: &str = "updates.json";

impl UpdatePrefs {
    pub fn load(dir: &Path) -> Self {
        std::fs::read_to_string(dir.join(PREFS_FILE))
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, dir: &Path) -> std::io::Result<()> {
        std::fs::create_dir_all(dir)?;
        std::fs::write(
            dir.join(PREFS_FILE),
            serde_json::to_string_pretty(self).map_err(std::io::Error::other)?,
        )
    }
}

/// Which feed to read. A player who opted in reads the dev feed. So does a player whose app is too old
/// for a server running a pre-release (`0.6.7` against `0.7.0-dev.1`): only a dev build speaks that
/// server's protocol, so they are offered it whether or not they opted in. Within the same MAJOR.MINOR
/// there is nothing to force, so a dev server does not pull release players onto dev builds.
pub fn use_dev_feed(opted_in: bool, app_version: &str, server_version: Option<&str>) -> bool {
    use crate::version_check::{compare_versions, VersionRelation};
    if opted_in {
        return true;
    }
    let Some(server) = server_version else {
        return false;
    };
    let pre_release = server.trim().contains('-');
    pre_release && compare_versions(app_version, server) == VersionRelation::AppOlder
}

/// The feed choice for the signed-in server: asks it for its version (a failure means "unknown").
async fn dev_feed_for(app: &AppHandle, server: &str) -> bool {
    let server_version = crate::account::AccountClient::new(server)
        .server_version()
        .await;
    use_dev_feed(
        dev_builds_wanted(app),
        env!("CARGO_PKG_VERSION"),
        server_version.as_deref(),
    )
}

fn dev_builds_wanted(app: &AppHandle) -> bool {
    crate::account::data_dir(app)
        .map(|dir| UpdatePrefs::load(&dir).include_dev_builds)
        .unwrap_or(false)
}

#[tauri::command]
pub fn update_dev_builds_get(app: AppHandle) -> bool {
    dev_builds_wanted(&app)
}

#[tauri::command]
pub fn update_dev_builds_set(app: AppHandle, enabled: bool) -> Result<(), String> {
    let dir = crate::account::data_dir(&app).ok_or("no place to save the choice")?;
    UpdatePrefs {
        include_dev_builds: enabled,
    }
    .save(&dir)
    .map_err(|e| e.to_string())
}

/// Whether this install can update itself from the app. The updater swaps files in place on Windows, macOS
/// and the Linux AppImage; a `.deb` or `.rpm` is installed through `pkexec` (see `package_update`). Without
/// `pkexec` the player is sent to the server's download page instead.
fn self_update_supported(on_linux: bool, running_as_appimage: bool) -> bool {
    !on_linux || running_as_appimage
}

#[tauri::command]
pub fn update_can_install() -> bool {
    self_update_supported(
        cfg!(target_os = "linux"),
        std::env::var_os("APPIMAGE").is_some(),
    ) || (package_update::installed_as().is_some() && package_update::has_pkexec())
}

/// The server's download page, where the newest installers for every platform are listed.
/// A player who turned on "Include dev builds" gets the page with `?dev=1`, which lists the dev installers.
fn download_page_url(server: &str, dev_builds: bool) -> String {
    let page = format!("{}/download", server.trim_end_matches('/'));
    if dev_builds {
        format!("{page}?dev=1")
    } else {
        page
    }
}

/// Opens the signed-in server's download page in the system browser. The address is built here from
/// the server the app is signed in to, so the webview cannot ask for any other page.
#[tauri::command]
pub async fn update_open_download(
    app: AppHandle,
    accounts: State<'_, AccountState>,
) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let server = accounts
        .server()
        .await
        .ok_or("sign in to a server first: the download page is on it")?;
    app.opener()
        .open_url(
            download_page_url(&server, dev_feed_for(&app, &server).await),
            None::<&str>,
        )
        .map_err(|_| "could not open your browser".to_string())
}

/// An update found by [`update_check`], waiting for the player to accept it.
#[derive(Default)]
pub struct PendingUpdate(tokio::sync::Mutex<Option<tauri_plugin_updater::Update>>);

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub notes: Option<String>,
    pub current: String,
}

fn build_updater(
    app: &AppHandle,
    server: &str,
    dev_builds: bool,
) -> Result<tauri_plugin_updater::Updater, String> {
    let endpoint =
        url::Url::parse(&update_endpoint(server, dev_builds)).map_err(|e| e.to_string())?;
    app.updater_builder()
        .endpoints(vec![endpoint])
        .map_err(|e| e.to_string())?
        .build()
        .map_err(|e| e.to_string())
}

/// Asks the server whether a newer build exists. `Ok(None)` means up to date (or the server offers
/// no updates).
#[tauri::command]
pub async fn update_check(
    app: AppHandle,
    accounts: State<'_, AccountState>,
    pending: State<'_, PendingUpdate>,
) -> Result<Option<UpdateInfo>, String> {
    let server = accounts
        .server()
        .await
        .ok_or("sign in to a server first: updates come from it")?;
    let dev_builds = dev_feed_for(&app, &server).await;
    eprintln!(
        "[updater] checking {}",
        update_endpoint(&server, dev_builds)
    );
    let update = build_updater(&app, &server, dev_builds)?
        .check()
        .await
        .map_err(|e| {
            eprintln!("[updater] check failed: {e}");
            e.to_string()
        })?;
    match &update {
        Some(u) => eprintln!(
            "[updater] {} is available (running {})",
            u.version, u.current_version
        ),
        None => eprintln!("[updater] up to date"),
    }
    let info = update.as_ref().map(|u| UpdateInfo {
        version: u.version.clone(),
        notes: u.body.clone(),
        current: u.current_version.clone(),
    });
    *pending.0.lock().await = update;
    Ok(info)
}

/// How an [`update_install`] ended. A successful install is usually not seen by the panel: the app restarts.
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum InstallResult {
    Restarting,
    /// The player dismissed the password box. Nothing changed.
    Cancelled,
    /// This install cannot take what the server offers: open the download page.
    UseDownloadPage,
    /// The package manager refused it: show why, and offer the download page.
    Failed {
        message: String,
    },
}

/// Downloads, verifies the signature of, and installs the update found by [`update_check`], then
/// restarts the app. Anything short of an install leaves the update waiting, so the button works again.
#[tauri::command]
pub async fn update_install(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
) -> Result<InstallResult, String> {
    let mut slot = pending.0.lock().await;
    let update = slot
        .as_ref()
        .ok_or("there is no update waiting; check for updates first")?;
    let installed = package_update::installed_as();
    match package_update::route_for(
        installed,
        &update.download_url,
        package_update::has_pkexec(),
    ) {
        Route::DownloadPage => return Ok(InstallResult::UseDownloadPage),
        Route::Plugin => update
            .download_and_install(|_, _| {}, || {})
            .await
            .map_err(|e| e.to_string())?,
        Route::Package(kind) => {
            // `download` checks the signature before it returns the bytes.
            let bytes = update
                .download(|_, _| {}, || {})
                .await
                .map_err(|e| e.to_string())?;
            let advertised = update.version.clone();
            let outcome = tauri::async_runtime::spawn_blocking(move || {
                package_update::install(kind, &bytes, &advertised)
            })
            .await
            .map_err(|e| e.to_string())?;
            match outcome {
                InstallOutcome::Installed => {}
                InstallOutcome::Cancelled => return Ok(InstallResult::Cancelled),
                InstallOutcome::Failed(message) => return Ok(InstallResult::Failed { message }),
            }
        }
    }
    *slot = None;
    drop(slot);
    restart_after_update(&app);
    Ok(InstallResult::Restarting)
}

/// Quits the app (the update-needed screen's way out). The tray's Quit does the same.
#[tauri::command]
pub fn app_quit(app: AppHandle) {
    app.exit(0);
}

/// Under the crash-recovery supervisor the app must exit with the restart code (a plain restart
/// would start an unsupervised copy); standalone, restart normally.
fn restart_after_update(app: &AppHandle) {
    if std::env::var_os(CHILD_ENV).is_some() {
        app.exit(RESTART_EXIT_CODE);
    } else {
        app.restart();
    }
}

#[cfg(test)]
#[path = "../test/updater.rs"]
mod tests;
