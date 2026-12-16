use super::*;
use std::ffi::OsString;
use std::path::Path;

fn url(file: &str) -> url::Url {
    url::Url::parse(&format!("https://play.example.com/updates/{file}")).unwrap()
}

#[test]
fn the_kind_comes_from_the_file_the_feed_points_at() {
    assert_eq!(
        package_kind_of(&url("VTT.Chat_0.9.1_amd64.deb")),
        Some(PackageKind::Deb)
    );
    assert_eq!(
        package_kind_of(&url("VTT.Chat-0.9.1-1.x86_64.rpm")),
        Some(PackageKind::Rpm)
    );
    assert_eq!(package_kind_of(&url("VTT.Chat_0.9.1_amd64.AppImage")), None);
}

#[test]
fn each_kind_is_installed_by_its_own_tool() {
    let path = Path::new("/tmp/x/package.deb");
    assert_eq!(
        install_args(PackageKind::Deb, path),
        ["dpkg", "-i", "/tmp/x/package.deb"].map(OsString::from)
    );
    assert_eq!(
        install_args(PackageKind::Rpm, Path::new("/tmp/x/package.rpm")),
        ["rpm", "-U", "/tmp/x/package.rpm"].map(OsString::from)
    );
}

#[test]
fn a_dismissed_password_box_is_a_cancel_and_anything_else_is_a_failure() {
    assert_eq!(outcome_of(Some(0), ""), InstallOutcome::Installed);
    assert_eq!(outcome_of(Some(126), ""), InstallOutcome::Cancelled);
    assert_eq!(
        outcome_of(Some(1), "dpkg: dependency problems prevent configuration\n"),
        InstallOutcome::Failed("dpkg: dependency problems prevent configuration".into())
    );
    assert!(matches!(outcome_of(None, ""), InstallOutcome::Failed(m) if !m.is_empty()));
}

#[test]
fn a_package_install_takes_only_its_own_kind_of_file_and_only_with_pkexec() {
    let deb = url("a.deb");
    let rpm = url("a.rpm");
    let appimage = url("a.AppImage");
    let deb_install = Some(PackageKind::Deb);
    assert_eq!(
        route_for(deb_install, &deb, true),
        Route::Package(PackageKind::Deb)
    );
    // Tauri falls back to the AppImage's entry when a feed has no package in it.
    assert_eq!(route_for(deb_install, &appimage, true), Route::DownloadPage);
    assert_eq!(route_for(deb_install, &rpm, true), Route::DownloadPage);
    assert_eq!(route_for(deb_install, &deb, false), Route::DownloadPage);
    // Not a package install (Windows, macOS, an AppImage): the updater does it itself.
    assert_eq!(route_for(None, &appimage, true), Route::Plugin);
}

#[test]
fn a_program_is_found_only_where_the_path_has_it() {
    let dir = tempfile::tempdir().unwrap();
    let path = std::env::join_paths([dir.path()]).unwrap();
    assert!(!on_path("pkexec", Some(&path)));
    std::fs::write(dir.path().join("pkexec"), "").unwrap();
    assert!(on_path("pkexec", Some(&path)));
    assert!(!on_path("pkexec", None));
}

// The signature says the bytes are ours, not which release they are: the feed's version is the server's word.
#[test]
fn only_this_apps_package_at_the_advertised_version_may_be_installed() {
    assert!(check_contents("vtt-chat", "0.9.1", "0.9.1").is_ok());
    assert!(check_contents("vtt-chat", "0.9.0-dev.5", "0.9.0-dev.5").is_ok());
    let old = check_contents("vtt-chat", "0.8.0", "9.9.9").unwrap_err();
    assert!(old.contains("0.8.0") && old.contains("9.9.9"), "{old}");
    assert!(check_contents("something-else", "0.9.1", "0.9.1").is_err());
    assert!(check_contents("vtt-chat", "", "0.9.1").is_err());
}

#[test]
fn a_file_that_cannot_be_read_as_a_package_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("package.deb");
    std::fs::write(&path, "not a package").unwrap();
    assert!(read_contents(PackageKind::Deb, &path).is_err());
}
