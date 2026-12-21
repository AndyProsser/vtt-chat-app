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

#[test]
fn the_server_counts_as_down_only_when_it_is_still_gone_after_the_grace() {
    let mut m = TrayModel::default();
    m.link_back();
    assert!(!m.down());
    let first = m.link_lost();
    assert!(!m.down(), "not yet: a blip must not grey the menu");
    assert!(m.grace_over(first));
    assert!(m.down());
    m.link_back();
    assert!(!m.down());
}

#[test]
fn a_blip_that_ends_inside_the_grace_never_shows_as_down() {
    let mut m = TrayModel::default();
    let lost = m.link_lost();
    m.link_back();
    assert!(!m.grace_over(lost));
    assert!(!m.down());
}

#[test]
fn an_old_timer_cannot_mark_a_newer_outage_down_early() {
    let mut m = TrayModel::default();
    let first = m.link_lost();
    m.link_back();
    let second = m.link_lost();
    assert!(!m.grace_over(first));
    assert!(m.grace_over(second));
}

#[test]
fn ending_the_session_clears_down_and_cancels_the_timer() {
    let mut m = TrayModel::default();
    let lost = m.link_lost();
    m.session_ended();
    assert!(!m.grace_over(lost));
    assert!(!m.down());
}
