use super::*;

#[test]
fn the_endpoint_is_under_the_server_whatever_its_trailing_slash_or_path() {
    assert_eq!(
        update_endpoint("https://play.example.com", false),
        "https://play.example.com/updates/latest.json"
    );
    assert_eq!(
        update_endpoint("http://192.168.1.5:3000/", false),
        "http://192.168.1.5:3000/updates/latest.json"
    );
    assert_eq!(
        update_endpoint("https://example.com/vtt", false),
        "https://example.com/vtt/updates/latest.json"
    );
}

/// A command that is registered but not allowed fails in the webview with a permission error and
/// nothing else (the "Include dev builds" switch once stayed dead this way), so keep them in step.
#[test]
fn every_registered_command_is_allowed_to_the_panels() {
    let lib = include_str!("../src/lib.rs");
    let allowed = include_str!("../permissions/allow-app-commands.toml");
    let body = lib
        .split("generate_handler![")
        .nth(1)
        .and_then(|rest| rest.split("])").next())
        .expect("the command list in lib.rs");
    for name in body
        .split(',')
        .filter_map(|entry| entry.trim().rsplit("::").next())
        .filter(|name| !name.is_empty())
    {
        assert!(
            allowed.contains(&format!("\"{name}\"")),
            "{name} is not allowed"
        );
    }
}

#[test]
fn only_package_manager_installs_cannot_replace_themselves() {
    assert!(self_update_supported(false, false)); // Windows, macOS
    assert!(self_update_supported(true, true)); // Linux AppImage
    assert!(!self_update_supported(true, false)); // .deb / .rpm
}

#[test]
fn the_download_page_is_under_the_server_whatever_its_trailing_slash() {
    assert_eq!(
        download_page_url("https://play.example.com/", false),
        "https://play.example.com/download"
    );
    assert_eq!(
        download_page_url("http://localhost:3000", false),
        "http://localhost:3000/download"
    );
}

#[test]
fn a_player_on_dev_builds_opens_the_download_page_for_them() {
    assert_eq!(
        download_page_url("https://play.example.com/", true),
        "https://play.example.com/download?dev=1"
    );
}

#[test]
fn dev_builds_are_read_from_their_own_feed() {
    assert_eq!(
        update_endpoint("https://play.example.com/", true),
        "https://play.example.com/updates/dev/latest.json"
    );
}

#[test]
fn players_get_releases_only_until_they_opt_in() {
    let dir = std::env::temp_dir().join(format!("vtt-upd-{}", std::process::id()));
    assert!(!UpdatePrefs::load(&dir).include_dev_builds);
    UpdatePrefs {
        include_dev_builds: true,
    }
    .save(&dir)
    .unwrap();
    assert!(UpdatePrefs::load(&dir).include_dev_builds);
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_release_player_follows_a_dev_server_they_are_too_old_for() {
    // 0.6.7 cannot talk to a 0.7.0-dev.1 server, and only a dev build matches it.
    assert!(use_dev_feed(false, "0.6.7", Some("0.7.0-dev.1")));
    assert!(use_dev_feed(false, "0.6.7", Some("0.7.0-rc.2")));
}

#[test]
fn a_release_player_stays_on_releases_when_nothing_forces_otherwise() {
    // Same line, so no protocol mismatch: a dev server does not pull its players onto dev builds.
    assert!(!use_dev_feed(false, "0.7.0", Some("0.7.1-dev.1")));
    // A release server has a release for them.
    assert!(!use_dev_feed(false, "0.6.7", Some("0.7.0")));
    // Unknown server version: stay on the safe channel.
    assert!(!use_dev_feed(false, "0.6.7", None));
    // A newer app is not helped by an older dev feed.
    assert!(!use_dev_feed(false, "0.8.0", Some("0.7.0-dev.1")));
}

#[test]
fn opting_in_always_reads_the_dev_feed() {
    assert!(use_dev_feed(true, "0.7.0", None));
    assert!(use_dev_feed(true, "0.7.0", Some("0.7.0")));
}
