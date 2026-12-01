use super::*;

#[test]
fn leaving_voice_reports_a_disconnected_empty_room() {
    let payload = LiveKitStatePayload::left_voice();
    assert!(!payload.connected);
    assert!(payload.room_name.is_none());
    assert!(payload.participant_identities.is_empty());
}
