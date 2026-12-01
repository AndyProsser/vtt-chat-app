use super::*;

fn now() -> SystemTime {
    SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000)
}

fn status(change: RecordingChange) -> ServerEvent {
    ServerEvent::RecordingStatus {
        campaign_id: "c".into(),
        recording_id: "r1".into(),
        status: change,
        started_at: None,
        processing: None,
    }
}

fn state(capturing: bool, acknowledged: bool) -> ServerEvent {
    ServerEvent::RecordingState {
        campaign_id: "c".into(),
        recording: Some(RecordingInfo {
            recording_id: "r1".into(),
            capturing,
            acknowledged,
            started_at: None,
            grace_seconds: None,
            processing: None,
        }),
    }
}

fn indicator(c: &str, i: Indicator) -> Command {
    Command::SetIndicator {
        campaign_id: c.into(),
        indicator: i,
    }
}

#[test]
fn a_live_start_closes_the_gate_then_plays_the_cue_and_shows_the_indicator() {
    let mut c = Coordinator::new();
    let commands = c.on_server_event(&status(RecordingChange::Started), now());
    assert_eq!(
        commands,
        vec![
            indicator("c", Indicator::Recording),
            Command::GateCapture(true),
            Command::PlayCue(Cue::Start),
        ]
    );
    assert!(
        !c.capture_allowed(),
        "nothing is captured until the cue has finished"
    );
}

#[test]
fn the_gate_opens_and_the_ack_is_sent_only_after_the_cue_finishes() {
    let mut c = Coordinator::new();
    c.on_server_event(&status(RecordingChange::Started), now());
    assert_eq!(
        c.cue_finished(),
        vec![
            Command::SendAck {
                campaign_id: "c".into(),
                recording_id: "r1".into(),
            },
            Command::GateCapture(false),
        ]
    );
    assert!(c.capture_allowed());
    assert!(c.cue_finished().is_empty(), "finishing twice does nothing");
}

#[test]
fn a_late_joiner_who_has_not_heard_the_cue_hears_it_before_being_captured() {
    let mut c = Coordinator::new();
    let commands = c.on_server_event(&state(true, false), now());
    assert_eq!(
        commands,
        vec![
            indicator("c", Indicator::Recording),
            Command::GateCapture(true),
            Command::PlayCue(Cue::Start),
        ]
    );
    assert!(!c.capture_allowed());
}

#[test]
fn a_quick_reconnect_stays_quiet_because_the_server_says_it_was_acknowledged() {
    let mut c = Coordinator::new();
    let commands = c.on_server_event(&state(true, true), now());
    assert_eq!(commands, vec![indicator("c", Indicator::Recording)]);
    assert!(c.capture_allowed());
}

#[test]
fn pause_resume_and_stop_each_play_their_own_cue_without_gating() {
    let mut c = Coordinator::new();
    assert_eq!(
        c.on_server_event(&status(RecordingChange::Paused), now()),
        vec![
            indicator("c", Indicator::Paused),
            Command::PlayCue(Cue::Pause)
        ]
    );
    assert_eq!(
        c.on_server_event(&status(RecordingChange::Resumed), now()),
        vec![
            indicator("c", Indicator::Recording),
            Command::PlayCue(Cue::Resume)
        ]
    );
    assert_eq!(
        c.on_server_event(&status(RecordingChange::Stopped), now()),
        vec![indicator("c", Indicator::None), Command::PlayCue(Cue::Stop)]
    );
    assert!(c.capture_allowed());
}

#[test]
fn joining_a_paused_recording_shows_the_indicator_and_plays_nothing() {
    let mut c = Coordinator::new();
    let commands = c.on_server_event(&state(false, false), now());
    assert_eq!(commands, vec![indicator("c", Indicator::Paused)]);
    assert!(c.capture_allowed());
}

#[test]
fn no_recording_in_the_state_clears_the_indicator() {
    let mut c = Coordinator::new();
    c.on_server_event(&state(true, true), now());
    let none = ServerEvent::RecordingState {
        campaign_id: "c".into(),
        recording: None,
    };
    assert_eq!(
        c.on_server_event(&none, now()),
        vec![indicator("c", Indicator::None)]
    );
}

#[test]
fn a_recording_that_stops_before_the_cue_finishes_releases_the_gate() {
    let mut c = Coordinator::new();
    c.on_server_event(&status(RecordingChange::Started), now());
    let commands = c.on_server_event(&status(RecordingChange::Stopped), now());
    assert!(commands.contains(&Command::GateCapture(false)));
    assert!(c.capture_allowed());
    assert!(
        c.cue_finished().is_empty(),
        "the cue that was playing must not acknowledge a recording that has ended"
    );
}

#[test]
fn a_cue_that_cannot_play_opens_the_gate_but_does_not_acknowledge() {
    let mut c = Coordinator::new();
    c.on_server_event(&status(RecordingChange::Started), now());
    assert_eq!(c.cue_failed(), vec![Command::GateCapture(false)]);
    assert!(c.capture_allowed());
}

#[test]
fn a_stop_for_another_campaign_does_not_release_this_ones_gate() {
    let mut c = Coordinator::new();
    c.on_server_event(&status(RecordingChange::Started), now());
    let other = ServerEvent::RecordingStatus {
        campaign_id: "other".into(),
        recording_id: "r9".into(),
        status: RecordingChange::Stopped,
        started_at: None,
        processing: None,
    };
    c.on_server_event(&other, now());
    assert!(!c.capture_allowed());
}

#[test]
fn signing_out_clears_indicators_and_releases_the_gate() {
    let mut c = Coordinator::new();
    c.on_server_event(&status(RecordingChange::Started), now());
    let commands = c.reset();
    assert!(commands.contains(&indicator("c", Indicator::None)));
    assert!(commands.contains(&Command::GateCapture(false)));
    assert!(c.capture_allowed());
}

#[test]
fn unrelated_server_events_do_nothing() {
    let mut c = Coordinator::new();
    let chat = ServerEvent::RosterChanged {
        campaign_id: "c".into(),
    };
    assert!(c.on_server_event(&chat, now()).is_empty());
}
