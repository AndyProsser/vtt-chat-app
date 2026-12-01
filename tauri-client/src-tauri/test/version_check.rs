use super::VersionRelation::*;
use super::*;

#[test]
fn older_app_by_minor() {
    assert_eq!(compare_versions("0.3.2", "0.4.0-dev.1"), AppOlder);
}

#[test]
fn newer_app_by_minor() {
    assert_eq!(compare_versions("0.5.1", "0.4.9"), AppNewer);
}

#[test]
fn major_dominates_minor() {
    assert_eq!(compare_versions("1.0.0", "0.9.0"), AppNewer);
    assert_eq!(compare_versions("0.9.0", "1.0.0"), AppOlder);
    assert_eq!(compare_versions("1.2.0", "1.3.0"), AppOlder);
}

#[test]
fn prerelease_and_patch_are_not_a_warning() {
    assert_eq!(compare_versions("0.4.0", "0.4.0-dev.2"), PatchDiffers);
    assert_eq!(compare_versions("0.4.1", "0.4.0"), PatchDiffers);
    assert_eq!(compare_versions("0.4.0-dev.1", "0.4.7"), PatchDiffers);
    assert_eq!(compare_versions("0.4.0-rc.1", "0.4.0-dev.9"), PatchDiffers);
}

#[test]
fn identical_is_a_match() {
    assert_eq!(compare_versions("0.4.0", "0.4.0"), Match);
    assert_eq!(compare_versions("0.4.0-dev.1", "0.4.0-dev.1"), Match);
}

#[test]
fn tolerates_v_prefix_build_metadata_and_whitespace() {
    assert_eq!(compare_versions("v0.4.0", "0.4.0"), PatchDiffers);
    assert_eq!(compare_versions("0.4.0+abc", "0.4.0\n"), PatchDiffers);
    assert_eq!(compare_versions("0.3.0", " 0.4.0 "), AppOlder);
}

#[test]
fn junk_is_unknown() {
    for junk in [
        "", "banana", "0.4", "0.4.x", "1.2.3.4", "-1.0.0", "0..1", "<html>",
    ] {
        assert_eq!(compare_versions("0.4.0", junk), Unknown, "{junk}");
        assert_eq!(compare_versions(junk, "0.4.0"), Unknown, "{junk}");
    }
    assert_eq!(compare_versions("", ""), Unknown);
}

#[test]
fn app_version_itself_parses() {
    assert!(parse(env!("CARGO_PKG_VERSION")).is_some());
}

#[test]
fn no_server_version_is_unknown() {
    let r = result(None);
    assert_eq!(r.relation, Unknown);
    assert_eq!(r.server_version, None);
}

#[test]
fn serialises_camel_case() {
    let json = serde_json::to_value(result(Some("0.0.1".into()))).unwrap();
    assert_eq!(json["relation"], "appNewer");
    assert!(json["appVersion"].is_string());
    assert_eq!(json["serverVersion"], "0.0.1");
}
