use super::external_link;

#[test]
fn only_web_links_open() {
    assert_eq!(
        external_link(" https://example.com/a b ").unwrap(),
        "https://example.com/a%20b"
    );
    assert!(external_link("http://localhost:8080/x").is_ok());
    for bad in [
        "file:///etc/passwd",
        "javascript:alert(1)",
        "mailto:a@b.c",
        "steam://run/1",
        "https://",
        "not a url",
        "",
    ] {
        assert!(external_link(bad).is_err(), "{bad}");
    }
    assert!(external_link(&format!("https://e.com/{}", "a".repeat(2000))).is_err());
}
