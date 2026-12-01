use super::*;

#[test]
fn finds_the_bundled_webkit_helpers_only_inside_an_appimage() {
    let helper = "/tmp/app/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/WebKitNetworkProcess";
    let found = appimage_webkit_exec_path(Some("/tmp/app"), |p| p.to_str() == Some(helper));
    assert_eq!(
        found.as_deref(),
        Some(std::path::Path::new(
            "/tmp/app/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1"
        ))
    );
    assert_eq!(
        appimage_webkit_exec_path(None, |_| true),
        None,
        "not an AppImage"
    );
    assert_eq!(
        appimage_webkit_exec_path(Some("/tmp/app"), |_| false),
        None,
        "no helper bundled"
    );
}

#[test]
fn no_fixes_off_linux() {
    assert!(webkit_env_fixes(false, |_| false).is_empty());
}

#[test]
fn respects_a_value_the_user_set() {
    assert!(webkit_env_fixes(true, |name| name == "WEBKIT_DISABLE_DMABUF_RENDERER").is_empty());
}

#[test]
fn sets_the_dmabuf_workaround_on_linux() {
    assert_eq!(
        webkit_env_fixes(true, |_| false),
        vec![("WEBKIT_DISABLE_DMABUF_RENDERER", "1")]
    );
}
