use super::switch_blocked;

#[test]
fn only_a_dm_with_a_recording_open_is_held_in_their_campaign() {
    assert!(switch_blocked(Some("dm"), true));
    assert!(
        !switch_blocked(Some("dm"), false),
        "no recording, free to go"
    );
    assert!(!switch_blocked(Some("player"), true), "players come and go");
    assert!(!switch_blocked(None, true), "no current campaign");
}
