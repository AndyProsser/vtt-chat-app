use super::*;

fn server(t: &str, d: Value, seq: Option<u64>) -> String {
    match seq {
        Some(seq) => json!({ "v": 1, "t": t, "seq": seq, "ts": 1, "d": d }).to_string(),
        None => json!({ "v": 1, "t": t, "ts": 1, "d": d }).to_string(),
    }
}

#[test]
fn decodes_each_server_frame_the_backend_sends() {
    let (e, _) = parse_server_frame(&server("auth.ok", json!({ "userId": "u1" }), None)).unwrap();
    assert_eq!(
        e,
        ServerEvent::AuthOk {
            user_id: "u1".into()
        }
    );

    let (e, _) = parse_server_frame(&server(
        "auth.revoked",
        json!({ "code": "session_invalid" }),
        None,
    ))
    .unwrap();
    assert_eq!(
        e,
        ServerEvent::AuthRevoked {
            code: "session_invalid".into()
        }
    );

    let (e, _) = parse_server_frame(&server(
        "snapshot",
        json!({ "campaignId": "c", "seq": 7, "members": [] }),
        None,
    ))
    .unwrap();
    assert!(
        matches!(e, ServerEvent::Snapshot { ref campaign_id, seq: 7, .. } if campaign_id == "c")
    );

    let (e, _) = parse_server_frame(&server(
        "resumed",
        json!({ "campaignId": "c", "epoch": "ep", "seq": 9, "replayed": 2 }),
        None,
    ))
    .unwrap();
    assert_eq!(
        e,
        ServerEvent::Resumed {
            campaign_id: "c".into(),
            epoch: "ep".into(),
            seq: 9,
            replayed: 2
        }
    );

    let (e, _) = parse_server_frame(&server(
        "speaking.update",
        json!({ "campaignId": "c", "userId": "u", "speaking": true }),
        None,
    ))
    .unwrap();
    assert_eq!(
        e,
        ServerEvent::SpeakingUpdate {
            campaign_id: "c".into(),
            user_id: "u".into(),
            speaking: true
        }
    );
}

#[test]
fn table_frames_keep_their_type_and_payload() {
    for t in [
        "chat.whisper",
        "party.state",
        "loot.dropped",
        "notification",
        "campaign.updated",
        "join.request",
        "join.decided",
        "sound.prefs",
    ] {
        let (e, _) = parse_server_frame(&server(t, json!({ "x": 1 }), None)).unwrap();
        assert_eq!(
            e,
            ServerEvent::Table {
                t: t.into(),
                data: json!({ "x": 1 })
            }
        );
    }
    let (e, _) = parse_server_frame(&server("who.knows", json!({}), None)).unwrap();
    assert!(matches!(e, ServerEvent::Unknown { .. }));
}

#[test]
fn only_known_table_commands_become_frames() {
    let f = command_frame("party.move", json!({ "campaignId": "c" })).unwrap();
    assert!(f.contains("\"t\":\"party.move\""));
    assert!(command_frame("party.aside", json!({ "campaignId": "c", "userId": null })).is_some());
    assert!(command_frame("auth", json!({})).is_none());
    assert!(command_frame("chat.message", json!({})).is_none());
    let w = whisper_frame("c", "u2", "psst");
    assert!(w.contains("\"to\":\"u2\""));
}

fn data_of(frame: &str) -> Value {
    serde_json::from_str::<Value>(frame).unwrap()["d"].clone()
}

#[test]
fn plain_chat_frame_has_no_kind_or_lang() {
    let d = data_of(&chat_frame("c", "hi", None, None, None));
    assert_eq!(d, json!({ "campaignId": "c", "text": "hi" }));
}

#[test]
fn chat_frame_carries_kind_and_lang_when_set() {
    let d = data_of(&chat_frame("c", "Hail", Some("say"), Some("elvish"), None));
    assert_eq!(
        d,
        json!({ "campaignId": "c", "text": "Hail", "kind": "say", "lang": "elvish" })
    );
    let d = data_of(&chat_frame("c", "late", Some("ooc"), Some(""), None));
    assert_eq!(d["kind"], "ooc");
    assert!(d.get("lang").is_none());
}

#[test]
fn whisper_frame_has_no_kind() {
    let d = data_of(&whisper_frame("c", "u2", "psst"));
    assert!(d.get("kind").is_none() && d.get("lang").is_none());
}

#[test]
fn incoming_chat_keeps_kind_and_lang_for_the_panels() {
    let (e, _) = parse_server_frame(&server(
        "chat.message",
        json!({ "campaignId": "c", "text": "x", "kind": "say", "lang": "dwarvish" }),
        Some(3),
    ))
    .unwrap();
    match e {
        ServerEvent::ChatMessage { data, .. } => {
            assert_eq!(data["kind"], "say");
            assert_eq!(data["lang"], "dwarvish");
        }
        other => panic!("unexpected {other:?}"),
    }
}

#[test]
fn chat_carries_its_sequence_number() {
    let (e, seq) = parse_server_frame(&server(
        "chat.message",
        json!({ "campaignId": "c", "text": "hi" }),
        Some(12),
    ))
    .unwrap();
    assert_eq!(seq, Some(12));
    assert!(matches!(e, ServerEvent::ChatMessage { seq: 12, .. }));
}

#[test]
fn unknown_types_are_ignored_not_errors() {
    let (e, _) = parse_server_frame(&server("something.new", json!({}), None)).unwrap();
    assert_eq!(
        e,
        ServerEvent::Unknown {
            t: "something.new".into()
        }
    );
}

#[test]
fn rejects_other_protocol_versions_and_bad_json() {
    assert_eq!(
        parse_server_frame(r#"{"v":2,"t":"auth.ok","d":{}}"#),
        Err(ParseError::Version(2))
    );
    assert!(matches!(
        parse_server_frame("{nope"),
        Err(ParseError::Json(_))
    ));
}

#[test]
fn tolerates_missing_fields_instead_of_panicking() {
    let (e, _) = parse_server_frame(r#"{"v":1,"t":"presence.update"}"#).unwrap();
    assert_eq!(
        e,
        ServerEvent::PresenceUpdate {
            campaign_id: String::new(),
            user_id: String::new(),
            online: false
        }
    );
}

#[test]
fn decodes_recording_changes_and_the_current_recording_state() {
    for (wire, expected) in [
        ("STARTED", RecordingChange::Started),
        ("PAUSED", RecordingChange::Paused),
        ("RESUMED", RecordingChange::Resumed),
        ("STOPPED", RecordingChange::Stopped),
    ] {
        let (e, _) = parse_server_frame(&server(
            "recording.status",
            json!({ "campaignId": "c", "recordingId": "r1", "status": wire }),
            None,
        ))
        .unwrap();
        assert_eq!(
            e,
            ServerEvent::RecordingStatus {
                campaign_id: "c".into(),
                recording_id: "r1".into(),
                status: expected,
                started_at: None,
                processing: None,
            }
        );
    }

    let (e, _) = parse_server_frame(&server(
        "recording.state",
        json!({ "campaignId": "c", "recording": {
            "recordingId": "r1", "status": "IN-PROGRESS", "acknowledged": true } }),
        None,
    ))
    .unwrap();
    assert_eq!(
        e,
        ServerEvent::RecordingState {
            campaign_id: "c".into(),
            recording: Some(RecordingInfo {
                recording_id: "r1".into(),
                capturing: true,
                acknowledged: true,
                started_at: None,
                grace_seconds: None,
                processing: None,
            })
        }
    );

    let (graced, _) = parse_server_frame(&server(
        "recording.state",
        json!({ "campaignId": "c", "recording": {
            "recordingId": "r1", "status": "IN-PROGRESS", "graceSeconds": 45 } }),
        None,
    ))
    .unwrap();
    match graced {
        ServerEvent::RecordingState {
            recording: Some(info),
            ..
        } => assert_eq!(info.grace_seconds, Some(45)),
        other => panic!("not a recording state: {other:?}"),
    }

    let (paused, _) = parse_server_frame(&server(
        "recording.state",
        json!({ "campaignId": "c", "recording": {
            "recordingId": "r1", "status": "PAUSED", "acknowledged": false } }),
        None,
    ))
    .unwrap();
    assert!(matches!(
        paused,
        ServerEvent::RecordingState {
            recording: Some(RecordingInfo {
                capturing: false,
                acknowledged: false,
                ..
            }),
            ..
        }
    ));

    let (none, _) = parse_server_frame(&server(
        "recording.state",
        json!({ "campaignId": "c", "recording": null }),
        None,
    ))
    .unwrap();
    assert_eq!(
        none,
        ServerEvent::RecordingState {
            campaign_id: "c".into(),
            recording: None
        }
    );
}

#[test]
fn the_recording_start_time_is_decoded_when_present() {
    let (status, _) = parse_server_frame(&server(
        "recording.status",
        json!({ "campaignId": "c", "recordingId": "r", "status": "PAUSED", "startedAt": 1000 }),
        None,
    ))
    .unwrap();
    assert!(matches!(
        status,
        ServerEvent::RecordingStatus {
            started_at: Some(1000),
            processing: None,
            ..
        }
    ));
    let (state, _) = parse_server_frame(&server(
        "recording.state",
        json!({ "campaignId": "c", "recording": {
            "recordingId": "r", "status": "IN-PROGRESS", "acknowledged": false, "startedAt": 2000 } }),
        None,
    ))
    .unwrap();
    assert!(matches!(
        state,
        ServerEvent::RecordingState {
            recording: Some(RecordingInfo {
                started_at: Some(2000),
                ..
            }),
            ..
        }
    ));
}

#[test]
fn an_unrecognised_recording_status_is_ignored_not_trusted() {
    let (e, _) = parse_server_frame(&server(
        "recording.status",
        json!({ "campaignId": "c", "recordingId": "r", "status": "EXPLODED" }),
        None,
    ))
    .unwrap();
    assert!(matches!(e, ServerEvent::Unknown { .. }));
}

#[test]
fn the_ack_frame_matches_the_backend_schema() {
    let ack: Value = serde_json::from_str(&recording_ack_frame("c", "r1")).unwrap();
    assert_eq!(
        ack,
        json!({ "v": 1, "t": "recording.ack", "d": { "campaignId": "c", "recordingId": "r1" } })
    );
}

#[test]
fn client_frames_match_the_backend_schema() {
    let auth: Value = serde_json::from_str(&auth_frame("tok", None)).unwrap();
    assert_eq!(
        auth,
        json!({ "v": 1, "t": "auth", "d": { "token": "tok" } })
    );

    let with_seq: Value = serde_json::from_str(&resume_frame("c", Some(("e1", 5)))).unwrap();
    assert_eq!(
        with_seq["d"],
        json!({ "campaignId": "c", "lastSeq": 5, "epoch": "e1" })
    );
    let without: Value = serde_json::from_str(&resume_frame("c", None)).unwrap();
    assert_eq!(without["d"], json!({ "campaignId": "c" }));

    let audio: Value = serde_json::from_str(&audio_state_frame("c", true, false, "away")).unwrap();
    assert_eq!(audio["t"], "audio.state");
    assert_eq!(
        audio["d"],
        json!({ "campaignId": "c", "inVoice": true, "muted": false, "status": "away" })
    );

    let stats: Value = serde_json::from_str(&stats_frame("c", 40.0, 5.0, 1.5)).unwrap();
    assert_eq!(stats["d"]["packetLossPct"], 1.5);
}

#[test]
fn the_mute_request_reaches_the_app_and_the_dm_may_send_it() {
    // Server -> the player's app: relayed as a table frame.
    assert!(is_table_frame("player.muteRequested"));
    // The DM's panel -> server: a known table command, so the panel may send it.
    assert!(is_table_command("player.mute"));
    let sent: Value = serde_json::from_str(
        &command_frame("player.mute", json!({ "campaignId": "c", "userId": "u" })).unwrap(),
    )
    .unwrap();
    assert_eq!(sent["t"], "player.mute");
    assert_eq!(sent["d"], json!({ "campaignId": "c", "userId": "u" }));
    // There is no frame that unmutes anyone.
    assert!(!is_table_command("player.unmute"));
}

#[test]
fn table_activity_reaches_the_app_as_a_table_frame() {
    assert!(is_table_frame("table.activity"));
    assert!(is_table_frame("recall.state"));
    assert!(is_table_frame("lore.state"));
}

#[test]
fn a_character_line_carries_the_speaker_and_a_blank_one_does_not() {
    let d = data_of(&chat_frame(
        "c",
        "Welcome.",
        Some("say"),
        Some("elvish"),
        Some("Mother Tidewarden"),
    ));
    assert_eq!(d["speaker"], "Mother Tidewarden");
    assert_eq!(d["kind"], "say");
    let plain = data_of(&chat_frame("c", "hi", None, None, Some("")));
    assert!(plain.get("speaker").is_none());
}

#[test]
fn the_end_of_session_frames_pass_both_ways() {
    for t in ["table.rules", "table.hangup", "recording.auto"] {
        assert!(is_table_frame(t), "{t}");
    }
    let sent: Value = serde_json::from_str(&hang_up_frame("c1")).unwrap();
    assert_eq!(sent["t"], "table.hangup");
    assert_eq!(sent["d"], json!({ "campaignId": "c1" }));
}

#[test]
fn the_timer_and_the_ai_helper_reach_the_app() {
    assert!(is_table_frame("timer.state"));
    assert!(is_table_frame("bridge.state"));
}
