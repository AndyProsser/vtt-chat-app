use super::*;

#[test]
fn recording_needs_the_microphone_to_itself() {
    assert_eq!(
        may_record(true, false),
        Err("Leave voice or mute before recording a narration".to_string())
    );
    assert_eq!(may_record(true, true), Ok(()));
    assert_eq!(may_record(false, false), Ok(()));
}
