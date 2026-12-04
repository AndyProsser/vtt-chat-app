use super::*;

fn chat(n: u64) -> Value {
    json!({ "t": "chat.message", "d": { "n": n } })
}

#[test]
fn table_frames_and_chat_are_forwarded_and_retained() {
    let table = ServerEvent::Table {
        t: "party.state".into(),
        data: json!({ "parties": [] }),
    };
    let (value, retain) = panel_event(&table).unwrap();
    assert_eq!(value["t"], "party.state");
    assert!(retain);
}

#[test]
fn recording_frames_reach_panels() {
    let status = ServerEvent::RecordingStatus {
        campaign_id: "c".into(),
        recording_id: "r1".into(),
        status: RecordingChange::Paused,
        started_at: Some(1000),
        processing: None,
    };
    let (value, retain) = panel_event(&status).unwrap();
    assert_eq!(value["t"], "recording.status");
    assert_eq!(value["d"]["status"], "PAUSED");
    assert_eq!(value["d"]["startedAt"], 1000);
    assert!(retain, "a panel opened mid-recording must learn the state");

    let none = ServerEvent::RecordingState {
        campaign_id: "c".into(),
        recording: None,
    };
    assert!(panel_event(&none).unwrap().0["d"]["recording"].is_null());

    let running = ServerEvent::RecordingState {
        campaign_id: "c".into(),
        recording: Some(rust_sync::RecordingInfo {
            recording_id: "r1".into(),
            capturing: true,
            acknowledged: false,
            started_at: Some(2000),
            grace_seconds: None,
            processing: None,
        }),
    };
    assert_eq!(
        panel_event(&running).unwrap().0["d"]["recording"]["startedAt"],
        2000
    );
}

#[test]
fn speaking_and_stats_are_live_only() {
    let speaking = ServerEvent::SpeakingUpdate {
        campaign_id: "c".into(),
        user_id: "u".into(),
        speaking: true,
    };
    assert!(!panel_event(&speaking).unwrap().1);
    assert!(panel_event(&ServerEvent::Unknown { t: "x".into() }).is_none());
}

#[test]
fn a_snapshot_resets_the_tail_and_hydrate_returns_both() {
    let feed = PanelFeed::default();
    feed.record(&chat(1), true);
    feed.record(&json!({ "t": "snapshot", "d": { "s": 1 } }), true);
    feed.record(&chat(2), true);
    feed.record(&json!({ "t": "speaking.update" }), false);
    let hydrated = feed.hydrate();
    assert_eq!(hydrated["snapshot"]["d"]["s"], 1);
    assert_eq!(hydrated["events"].as_array().unwrap().len(), 1);
    assert_eq!(hydrated["events"][0]["d"]["n"], 2);
}

#[test]
fn the_tail_is_bounded_and_never_evicts_the_snapshot() {
    let feed = PanelFeed::default();
    feed.record(&json!({ "t": "snapshot", "d": {} }), true);
    for n in 0..(TAIL_LIMIT as u64 + 50) {
        feed.record(&chat(n), true);
    }
    let hydrated = feed.hydrate();
    assert!(hydrated["snapshot"].is_object());
    let events = hydrated["events"].as_array().unwrap();
    assert_eq!(events.len(), TAIL_LIMIT);
    assert_eq!(events[0]["d"]["n"], 50);
    feed.clear();
    assert!(feed.hydrate()["snapshot"].is_null());
}

#[test]
fn table_activity_is_live_only_so_a_reopened_window_does_not_count_it_twice() {
    let activity = ServerEvent::Table {
        t: "table.activity".into(),
        data: json!({ "campaignId": "c", "kind": "chat" }),
    };
    let (value, retain) = panel_event(&activity).unwrap();
    assert_eq!(value["t"], "table.activity");
    assert!(!retain);
}
