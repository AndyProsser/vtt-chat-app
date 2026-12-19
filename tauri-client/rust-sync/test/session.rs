use super::*;
use serde_json::{json, Value};

fn server(t: &str, d: Value, seq: Option<u64>) -> String {
    match seq {
        Some(seq) => json!({ "v": 1, "t": t, "seq": seq, "ts": 1, "d": d }).to_string(),
        None => json!({ "v": 1, "t": t, "ts": 1, "d": d }).to_string(),
    }
}

fn sent(actions: &[Action]) -> Vec<Value> {
    actions
        .iter()
        .filter_map(|a| match a {
            Action::Send(text) => Some(serde_json::from_str(text).unwrap()),
            _ => None,
        })
        .collect()
}

fn authed(session: &mut Session) {
    session.on_open();
    session.on_text(&server("auth.ok", json!({ "userId": "u" }), None));
}

#[test]
fn authenticates_first_on_every_open() {
    let mut s = Session::new("tok");
    let first = sent(&s.on_open());
    assert_eq!(first.len(), 1);
    assert_eq!(first[0]["t"], "auth");
    assert_eq!(first[0]["d"]["token"], "tok");
}

#[test]
fn announces_the_app_protocol_in_the_auth_frame_when_set() {
    let mut s = Session::new("tok").with_app_protocol(Some(2));
    let first = sent(&s.on_open());
    assert_eq!(first[0]["d"]["protocol"], 2);
    let mut plain = Session::new("tok");
    assert!(sent(&plain.on_open())[0]["d"].get("protocol").is_none());
}

#[test]
fn an_update_required_error_is_final_and_never_retried() {
    let mut s = Session::new("tok").with_app_protocol(Some(1));
    s.on_open();
    let actions = s.on_text(&server(
        "error",
        json!({ "code": "update_required", "message": "update", "serverProtocol": 2 }),
        None,
    ));
    assert_eq!(
        actions,
        vec![Action::Emit(SyncEvent::IncompatibleServer), Action::Stop]
    );
    // The close that follows the error frame must not start a reconnect.
    assert_eq!(s.on_close(Some(CLOSE_BAD_REQUEST)), vec![Action::Stop]);
    assert_eq!(s.on_close(None), vec![Action::Stop]);
}

#[test]
fn resumes_each_campaign_after_auth_ok_and_only_then() {
    let mut s = Session::new("tok");
    assert!(s.subscribe("c1").is_empty(), "no resume before auth");
    s.on_open();
    let actions = s.on_text(&server("auth.ok", json!({ "userId": "u" }), None));
    let resumes = sent(&actions);
    assert_eq!(resumes.len(), 1);
    assert_eq!(resumes[0]["t"], "resume");
    assert_eq!(resumes[0]["d"], json!({ "campaignId": "c1" }));
    assert!(actions.contains(&Action::Emit(SyncEvent::Connected)));
}

#[test]
fn subscribing_while_connected_resumes_immediately() {
    let mut s = Session::new("tok");
    authed(&mut s);
    let resumes = sent(&s.subscribe("c2"));
    assert_eq!(resumes[0]["d"], json!({ "campaignId": "c2" }));
    assert!(s.subscribe("c2").is_empty(), "subscribing twice is a no-op");
}

#[test]
fn remembers_the_last_sequence_and_resumes_from_it_after_a_reconnect() {
    let mut s = Session::new("tok");
    s.subscribe("c");
    authed(&mut s);
    s.on_text(&server(
        "snapshot",
        json!({ "campaignId": "c", "epoch": "e1", "seq": 3 }),
        None,
    ));
    s.on_text(&server(
        "chat.message",
        json!({ "campaignId": "c", "text": "a" }),
        Some(4),
    ));
    s.on_text(&server(
        "chat.message",
        json!({ "campaignId": "c", "text": "b" }),
        Some(5),
    ));
    assert_eq!(s.last_seq("c"), Some(5));

    // The network drops and comes back.
    assert!(s.on_close(None).contains(&Action::Reconnect));
    s.on_open();
    let resumes = sent(&s.on_text(&server("auth.ok", json!({ "userId": "u" }), None)));
    assert_eq!(
        resumes[0]["d"],
        json!({ "campaignId": "c", "lastSeq": 5, "epoch": "e1" })
    );
}

#[test]
fn never_moves_the_cursor_backwards_on_old_events() {
    let mut s = Session::new("tok");
    s.subscribe("c");
    authed(&mut s);
    s.on_text(&server(
        "resumed",
        json!({ "campaignId": "c", "epoch": "e1", "seq": 10, "replayed": 0 }),
        None,
    ));
    s.on_text(&server(
        "chat.message",
        json!({ "campaignId": "c" }),
        Some(7),
    ));
    assert_eq!(s.last_seq("c"), Some(10));
}

#[test]
fn a_snapshot_may_reset_the_cursor_to_a_lower_number() {
    // The server restarted and its counter began again; the snapshot is the new truth.
    let mut s = Session::new("tok");
    s.subscribe("c");
    authed(&mut s);
    s.on_text(&server(
        "resumed",
        json!({ "campaignId": "c", "epoch": "e1", "seq": 40, "replayed": 0 }),
        None,
    ));
    s.on_text(&server(
        "snapshot",
        json!({ "campaignId": "c", "epoch": "e2", "seq": 2 }),
        None,
    ));
    assert_eq!(s.last_seq("c"), Some(2));
    assert_eq!(
        s.epoch("c"),
        Some("e2"),
        "the new stream's epoch replaces the old"
    );
}

#[test]
fn chat_before_any_snapshot_cannot_start_a_cursor() {
    // Without an epoch there is nothing to prove which stream the number belongs to.
    let mut s = Session::new("tok");
    s.subscribe("c");
    authed(&mut s);
    s.on_text(&server(
        "chat.message",
        json!({ "campaignId": "c" }),
        Some(9),
    ));
    assert_eq!(s.last_seq("c"), None);
}

#[test]
fn a_missing_epoch_is_never_stored_so_the_next_resume_asks_for_a_snapshot() {
    let mut s = Session::new("tok");
    s.subscribe("c");
    authed(&mut s);
    s.on_text(&server(
        "snapshot",
        json!({ "campaignId": "c", "seq": 4 }),
        None,
    ));
    assert_eq!(s.last_seq("c"), None);
    assert!(s.on_close(None).contains(&Action::Reconnect));
    s.on_open();
    let resumes = sent(&s.on_text(&server("auth.ok", json!({ "userId": "u" }), None)));
    assert_eq!(resumes[0]["d"], json!({ "campaignId": "c" }));
}

#[test]
fn revocation_stops_for_good() {
    let mut s = Session::new("tok");
    s.on_open();
    let actions = s.on_text(&server(
        "auth.revoked",
        json!({ "code": "session_invalid" }),
        None,
    ));
    assert!(actions.contains(&Action::Emit(SyncEvent::Revoked)));
    assert!(actions.contains(&Action::Stop));
    // …and the close that follows must not turn into a reconnect.
    assert_eq!(s.on_close(Some(CLOSE_UNAUTHORIZED)), vec![Action::Stop]);
}

#[test]
fn a_4401_close_alone_also_means_revoked() {
    let mut s = Session::new("tok");
    s.on_open();
    let actions = s.on_close(Some(CLOSE_UNAUTHORIZED));
    assert_eq!(
        actions,
        vec![Action::Emit(SyncEvent::Revoked), Action::Stop]
    );
}

#[test]
fn ordinary_closes_reconnect() {
    let mut s = Session::new("tok");
    authed(&mut s);
    let actions = s.on_close(Some(1006));
    assert!(actions.contains(&Action::Emit(SyncEvent::Disconnected)));
    assert!(actions.contains(&Action::Reconnect));
    assert!(!s.is_authenticated());
}

#[test]
fn a_newer_protocol_stops_instead_of_retrying() {
    let mut s = Session::new("tok");
    s.on_open();
    let actions = s.on_text(r#"{"v":2,"t":"auth.ok","d":{}}"#);
    assert_eq!(
        actions,
        vec![Action::Emit(SyncEvent::IncompatibleServer), Action::Stop]
    );
}

#[test]
fn garbage_frames_are_dropped_quietly() {
    let mut s = Session::new("tok");
    authed(&mut s);
    assert!(s.on_text("{not json").is_empty());
    assert!(s.is_authenticated());
}

#[test]
fn a_dead_server_is_noticed_soon_after_one_missed_ping() {
    // The server pings every 30 s; a power cut closes nothing, so silence is the only sign.
    let idle = crate::client::SyncConfig::default().idle_timeout;
    assert!(
        idle > std::time::Duration::from_secs(30) && idle <= std::time::Duration::from_secs(45)
    );
}
