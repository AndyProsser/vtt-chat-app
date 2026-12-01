use super::*;

#[test]
fn a_connect_link_yields_a_normalised_server_and_optional_code() {
    let link =
        connect_from_link("vtt-chat://connect?server=https%3A%2F%2Fplay.example.com%2F").unwrap();
    assert_eq!(link.server, "https://play.example.com");
    assert_eq!(link.code, None);
    let link = connect_from_link(
        "vtt-chat://connect?server=http%3A%2F%2F192.168.1.5%3A3000&code=abcd-2345",
    )
    .unwrap();
    assert_eq!(link.server, "http://192.168.1.5:3000");
    assert_eq!(link.code.as_deref(), Some("ABCD-2345"));
}

#[test]
fn a_long_token_passes_through_unchanged() {
    let token = "Zm9vYmFyLV9iYXo0NTY3ODkwQUJDREVGR0hJSktMTU4";
    let link = connect_from_link(&format!(
        "vtt-chat://connect?server=https%3A%2F%2Fx.com&code={token}"
    ))
    .unwrap();
    assert_eq!(
        link.code.as_deref(),
        Some(token),
        "case and hyphens are kept"
    );
    let hyphenated = "abcd-efgh_IJKL-mnop-qrst";
    let link = connect_from_link(&format!(
        "vtt-chat://connect?server=https%3A%2F%2Fx.com&code={hyphenated}"
    ))
    .unwrap();
    assert_eq!(link.code.as_deref(), Some(hyphenated));
}

#[test]
fn a_token_of_the_wrong_length_or_alphabet_voids_the_link() {
    let long = "a".repeat(129);
    let short = "a".repeat(19);
    for code in [
        long.as_str(),
        short.as_str(),
        "abcdefghijklmnopqrst%20u",
        "abcdefghijklmnopqrst.",
    ] {
        let link = format!("vtt-chat://connect?server=https%3A%2F%2Fx.com&code={code}");
        assert!(connect_from_link(&link).is_none(), "{code}");
    }
}

#[test]
fn a_malformed_code_voids_the_whole_link() {
    for code in ["ABCD-234I", "ABC", "ABCD-23456", "", "ABCD-2345%00"] {
        let link = format!("vtt-chat://connect?server=https%3A%2F%2Fx.com&code={code}");
        assert!(connect_from_link(&link).is_none(), "{code}");
    }
}

#[test]
fn anything_else_is_ignored() {
    for bad in [
        "https://connect?server=https%3A%2F%2Fx.com",
        "vtt-chat://other?server=https%3A%2F%2Fx.com",
        "vtt-chat://connect",
        "vtt-chat://connect?server=",
        "vtt-chat://connect?server=ftp%3A%2F%2Fx.com",
        "vtt-chat://connect?server=javascript%3Aalert(1)",
        "vtt-chat://connect?code=ABCD-2345",
        "not a url",
        "",
    ] {
        assert!(connect_from_link(bad).is_none(), "{bad}");
    }
}
