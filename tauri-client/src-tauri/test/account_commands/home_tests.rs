use super::home_page_url;

#[test]
fn builds_only_the_root_page_of_an_http_server() {
    assert_eq!(
        home_page_url(" play.example.com/ ").unwrap(),
        "https://play.example.com/"
    );
    assert_eq!(
        home_page_url("http://localhost:3000").unwrap(),
        "http://localhost:3000/"
    );
}

#[test]
fn refuses_other_schemes_junk_and_paths() {
    for bad in [
        "",
        "ftp://x.example",
        "javascript:alert(1)",
        "file:///etc/passwd",
        "a b",
        "user@host",
        "https://",
        "https://play.example.com/admin",
        "play.example.com/connect?c=ABCD-2345",
    ] {
        assert!(home_page_url(bad).is_err(), "{bad}");
    }
}
