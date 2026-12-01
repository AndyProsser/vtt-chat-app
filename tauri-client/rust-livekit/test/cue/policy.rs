use super::*;

const TTL: Duration = Duration::from_secs(30 * 60);

fn at(secs: u64) -> SystemTime {
    SystemTime::UNIX_EPOCH + Duration::from_secs(secs)
}

fn ack(id: &str, secs: u64) -> Acknowledgement {
    Acknowledgement {
        recording_id: id.to_string(),
        at: at(secs),
    }
}

#[test]
fn live_start_plays_the_cue_and_gates_capture() {
    let d = decide(
        RecordingStatus::Started,
        Source::Live,
        "r1",
        None,
        at(100),
        TTL,
    );
    assert_eq!(d.cue, Some(Cue::Start));
    assert!(d.gate_capture && d.acknowledge);
}

#[test]
fn live_pause_resume_stop_each_play_their_own_cue_without_gating() {
    for (status, cue) in [
        (RecordingStatus::Paused, Cue::Pause),
        (RecordingStatus::Resumed, Cue::Resume),
        (RecordingStatus::Stopped, Cue::Stop),
    ] {
        let d = decide(status, Source::Live, "r1", None, at(1), TTL);
        assert_eq!(d.cue, Some(cue));
        assert!(!d.gate_capture && !d.acknowledge);
    }
}

#[test]
fn a_late_joiner_hears_the_start_cue_before_capture() {
    let d = decide(
        RecordingStatus::InProgress,
        Source::Snapshot,
        "r1",
        None,
        at(5_000),
        TTL,
    );
    assert_eq!(d.cue, Some(Cue::Start));
    assert!(d.gate_capture && d.acknowledge);
}

#[test]
fn a_quick_reconnect_does_not_replay_the_cue() {
    let a = ack("r1", 1_000);
    let d = decide(
        RecordingStatus::InProgress,
        Source::Snapshot,
        "r1",
        Some(&a),
        at(1_060),
        TTL,
    );
    assert_eq!(d, NOTHING);
}

#[test]
fn an_expired_acknowledgement_replays_the_cue() {
    let a = ack("r1", 1_000);
    let d = decide(
        RecordingStatus::InProgress,
        Source::Snapshot,
        "r1",
        Some(&a),
        at(1_000 + 31 * 60),
        TTL,
    );
    assert_eq!(d.cue, Some(Cue::Start));
}

#[test]
fn an_acknowledgement_for_a_different_recording_does_not_count() {
    let a = ack("old", 1_000);
    let d = decide(
        RecordingStatus::InProgress,
        Source::Snapshot,
        "new",
        Some(&a),
        at(1_010),
        TTL,
    );
    assert_eq!(d.cue, Some(Cue::Start));
}

#[test]
fn snapshots_never_replay_missed_transitions() {
    for status in [RecordingStatus::Paused, RecordingStatus::Stopped] {
        assert_eq!(
            decide(status, Source::Snapshot, "r1", None, at(1), TTL),
            NOTHING
        );
    }
}

#[test]
fn joining_a_resumed_recording_counts_as_joining_a_running_one() {
    let d = decide(
        RecordingStatus::Resumed,
        Source::Snapshot,
        "r1",
        None,
        at(1),
        TTL,
    );
    assert_eq!(d.cue, Some(Cue::Start));
}

#[test]
fn a_live_in_progress_echo_is_not_a_transition() {
    assert_eq!(
        decide(
            RecordingStatus::InProgress,
            Source::Live,
            "r1",
            None,
            at(1),
            TTL
        ),
        NOTHING
    );
}

#[test]
fn a_clock_that_went_backwards_keeps_the_acknowledgement_valid() {
    let a = ack("r1", 2_000);
    let d = decide(
        RecordingStatus::InProgress,
        Source::Snapshot,
        "r1",
        Some(&a),
        at(1_000),
        TTL,
    );
    assert_eq!(d, NOTHING);
}
