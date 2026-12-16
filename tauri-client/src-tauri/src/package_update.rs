//! Updating a `.deb` or `.rpm` install from the app. Tauri's updater downloads the package and checks its
//! signature; this runs the one privileged step, `pkexec dpkg -i` or `pkexec rpm -U`, so the only password box is
//! the desktop's own. Tauri's own installer for these is not used: when its `pkexec` prompt is cancelled it asks
//! again itself and pipes the password into `sudo`.
//! Design: docs/superpowers/specs/2026-12-16-linux-package-updates-design.md

use std::ffi::{OsStr, OsString};
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PackageKind {
    Deb,
    Rpm,
}

impl PackageKind {
    fn extension(self) -> &'static str {
        match self {
            Self::Deb => "deb",
            Self::Rpm => "rpm",
        }
    }
}

/// What kind of package an update's download URL points at; `None` for anything else, including an AppImage.
pub fn package_kind_of(url: &url::Url) -> Option<PackageKind> {
    let path = url.path().to_ascii_lowercase();
    [PackageKind::Deb, PackageKind::Rpm]
        .into_iter()
        .find(|kind| path.ends_with(&format!(".{}", kind.extension())))
}

/// How this copy of the app was installed, if it was as a package.
pub fn installed_as() -> Option<PackageKind> {
    if !cfg!(target_os = "linux") {
        return None;
    }
    match tauri::utils::platform::bundle_type() {
        Some(tauri::utils::config::BundleType::Deb) => Some(PackageKind::Deb),
        Some(tauri::utils::config::BundleType::Rpm) => Some(PackageKind::Rpm),
        _ => None,
    }
}

/// Who installs the update that was found.
#[derive(Debug, PartialEq, Eq)]
pub enum Route {
    /// Tauri's updater, as on Windows, macOS and the AppImage.
    Plugin,
    Package(PackageKind),
    /// This install cannot take what the feed offers: send the player to the download page.
    DownloadPage,
}

pub fn route_for(installed: Option<PackageKind>, url: &url::Url, pkexec: bool) -> Route {
    match installed {
        None => Route::Plugin,
        Some(kind) if pkexec && package_kind_of(url) == Some(kind) => Route::Package(kind),
        Some(_) => Route::DownloadPage,
    }
}

pub fn on_path(program: &str, path: Option<&OsStr>) -> bool {
    path.is_some_and(|path| std::env::split_paths(path).any(|dir| dir.join(program).is_file()))
}

pub fn has_pkexec() -> bool {
    on_path("pkexec", std::env::var_os("PATH").as_deref())
}

/// The arguments after `pkexec`.
pub fn install_args(kind: PackageKind, path: &Path) -> Vec<OsString> {
    let (program, flag) = match kind {
        PackageKind::Deb => ("dpkg", "-i"),
        PackageKind::Rpm => ("rpm", "-U"),
    };
    vec![program.into(), flag.into(), path.into()]
}

/// What dpkg and rpm call this app.
const PACKAGE_NAME: &str = "vtt-chat";

/// The name and version the package says it is, read from the file itself.
pub fn read_contents(kind: PackageKind, path: &Path) -> Result<(String, String), String> {
    let ask = |program: &str, args: &[&OsStr]| -> Result<String, String> {
        match std::process::Command::new(program).args(args).output() {
            Ok(out) if out.status.success() => {
                Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
            }
            _ => Err("the update could not be read as a package".to_string()),
        }
    };
    let file = path.as_os_str();
    let field = |deb: &str, rpm: &str| match kind {
        PackageKind::Deb => ask("dpkg-deb", &["-f".as_ref(), file, deb.as_ref()]),
        PackageKind::Rpm => ask(
            "rpm",
            &["-qp".as_ref(), "--qf".as_ref(), rpm.as_ref(), file],
        ),
    };
    Ok((
        field("Package", "%{NAME}")?,
        field("Version", "%{VERSION}")?,
    ))
}

/// The updater's signature proves the file is one of our packages, but not which one: the version it was offered
/// under is the server's word. So the package must say it is this app, at that version, or an old signed release
/// could be installed as root by calling it new.
pub fn check_contents(name: &str, version: &str, advertised: &str) -> Result<(), String> {
    if name != PACKAGE_NAME {
        return Err(format!(
            "the update is a package called “{name}”, not this app"
        ));
    }
    if version != advertised {
        return Err(format!(
            "the server offered version {advertised} but the package is version {version}"
        ));
    }
    Ok(())
}

#[derive(Debug, PartialEq, Eq)]
pub enum InstallOutcome {
    Installed,
    Cancelled,
    Failed(String),
}

/// `pkexec` exits 126 when the person dismisses its prompt.
pub fn outcome_of(code: Option<i32>, stderr: &str) -> InstallOutcome {
    match code {
        Some(0) => InstallOutcome::Installed,
        Some(126) => InstallOutcome::Cancelled,
        _ => InstallOutcome::Failed(match stderr.trim() {
            "" => "the package could not be installed".to_string(),
            said => said.to_string(),
        }),
    }
}

/// Writes the verified package into a new private folder, installs it, and removes the folder whatever happened.
/// Blocks while the password box is open: call it off the async runtime's threads.
pub fn install(kind: PackageKind, bytes: &[u8], advertised: &str) -> InstallOutcome {
    let dir = match tempfile::Builder::new()
        .prefix("vtt-chat-update-")
        .tempdir()
    {
        Ok(dir) => dir,
        Err(e) => return InstallOutcome::Failed(format!("could not make a temporary folder: {e}")),
    };
    let path = dir.path().join(format!("package.{}", kind.extension()));
    if let Err(e) = std::fs::write(&path, bytes) {
        return InstallOutcome::Failed(format!("could not save the update: {e}"));
    }
    // Before anyone is asked for a password.
    if let Err(why) = read_contents(kind, &path)
        .and_then(|(name, version)| check_contents(&name, &version, advertised))
    {
        return InstallOutcome::Failed(why);
    }
    match std::process::Command::new("pkexec")
        .args(install_args(kind, &path))
        .output()
    {
        Ok(out) => outcome_of(out.status.code(), &String::from_utf8_lossy(&out.stderr)),
        Err(e) => InstallOutcome::Failed(format!("could not ask for permission to install: {e}")),
    }
}

#[cfg(test)]
#[path = "../test/package_update.rs"]
mod tests;
