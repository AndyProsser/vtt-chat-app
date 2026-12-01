use super::*;

#[test]
fn builds_the_websocket_address_from_the_server_address() {
    assert_eq!(
        websocket_url("https://vtt.example.com").unwrap(),
        "wss://vtt.example.com/ws"
    );
    assert_eq!(
        websocket_url("http://127.0.0.1:4000/").unwrap(),
        "ws://127.0.0.1:4000/ws"
    );
    assert_eq!(websocket_url("  https://h  ").unwrap(), "wss://h/ws");
}

#[test]
fn rejects_an_address_that_is_not_http() {
    assert!(websocket_url("vtt.example.com").is_err());
    assert!(websocket_url("ftp://x").is_err());
    assert!(websocket_url("https://").is_err());
}
