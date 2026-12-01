use super::{connect_page_url, typed_connect_code};

#[test]
fn a_typed_short_code_is_sent_in_its_canonical_form() {
    assert_eq!(typed_connect_code(" abcd-2345 ").unwrap(), "ABCD2345");
    assert_eq!(typed_connect_code("ab cd 2345").unwrap(), "ABCD2345");
}

#[test]
fn any_other_one_time_code_is_sent_as_typed_for_the_server_to_check() {
    // Shaped like `vtt-admin user code` and the SSO callback's code: 43 base64url characters.
    let long = "one-time-code-test-fixture-not-a-real-code";
    assert_eq!(typed_connect_code(&format!("  {long}\n")).unwrap(), long);
    // Not the short alphabet (has an O), so it is not rewritten either.
    assert_eq!(typed_connect_code("abcd-234o").unwrap(), "abcd-234o");
}

#[test]
fn a_long_link_token_is_sent_exactly_as_it_came_in_the_deep_link() {
    let token = "Zm9vYmFyLV9iYXo0NTY3ODkwQUJDREVGR0hJSktMTU4";
    assert_eq!(typed_connect_code(token).unwrap(), token);
}

#[test]
fn empty_or_over_long_input_is_refused() {
    for bad in ["".to_string(), "   ".to_string(), "x".repeat(257)] {
        assert_eq!(typed_connect_code(&bad).unwrap_err().code, "invalid_code");
    }
    assert!(typed_connect_code(&"x".repeat(256)).is_ok());
}
use crate::account::percent_encode_component;

#[test]
fn builds_the_connect_page_from_server_and_code() {
    assert_eq!(
        connect_page_url("play.example.com", "abcd2345").unwrap(),
        "https://play.example.com/connect?c=ABCD-2345"
    );
}

#[test]
fn a_trailing_slash_on_the_server_is_dropped() {
    assert_eq!(
        connect_page_url("http://localhost:3000/", "ABCD-2345").unwrap(),
        "http://localhost:3000/connect?c=ABCD-2345"
    );
}

#[test]
fn a_code_of_the_wrong_shape_is_rejected() {
    for bad in [
        "",
        "ABCD",
        "ABCD-2345&x=1",
        "ABCD-2345#frag",
        "ABCD-234O",
        "../../x",
    ] {
        let err = connect_page_url("play.example.com", bad).unwrap_err();
        assert_eq!(err.code, "invalid_code", "{bad:?}");
    }
}

#[test]
fn encoding_leaves_no_way_to_add_a_parameter_or_fragment() {
    let encoded = percent_encode_component("a&b#c d/?=");
    assert!(!encoded.contains(['&', '#', ' ', '/', '?', '=']));
    assert_eq!(encoded, "a%26b%23c%20d%2F%3F%3D");
    assert_eq!(percent_encode_component("ABCD-2345"), "ABCD-2345");
}
