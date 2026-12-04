use super::*;

#[test]
fn closed_if_either_side_closes_it() {
    assert!(effective_mute(true, false));
    assert!(effective_mute(false, true));
    assert!(effective_mute(true, true));
    assert!(!effective_mute(false, false));
}

#[test]
fn starts_muted_with_the_gate_open() {
    let gate = MicGate::default();
    assert!(gate.user_muted());
    assert!(!gate.gate_held());
    assert!(gate.effective());
}

#[test]
fn unmuting_cannot_open_a_held_gate() {
    let gate = MicGate::default();
    gate.set_gate(true);
    assert!(
        gate.set_user_muted(false),
        "the consent gate still holds the mic closed"
    );
}

#[test]
fn releasing_the_gate_cannot_unmute_a_muted_player() {
    let gate = MicGate::default();
    gate.set_user_muted(true);
    gate.set_gate(true);
    assert!(gate.set_gate(false), "the player is still muted");
}

#[test]
fn open_only_when_unmuted_and_gate_released() {
    let gate = MicGate::default();
    gate.set_user_muted(false);
    gate.set_gate(true);
    assert!(!gate.set_gate(false));
}

#[test]
fn a_dm_request_mutes_and_is_remembered_until_the_player_unmutes() {
    let gate = MicGate::default();
    gate.set_user_muted(false);
    assert!(!gate.requested());
    assert!(gate.note_request(), "an open mic is closed by the request");
    assert!(gate.requested());
    gate.set_user_muted(true);
    assert!(
        gate.requested(),
        "muting again must not forget why they were muted"
    );
    gate.set_user_muted(false);
    assert!(!gate.requested(), "unmuting clears it at once");
}

#[test]
fn a_request_to_someone_already_muted_changes_nothing() {
    let gate = MicGate::default(); // starts muted
    assert!(!gate.note_request());
    assert!(
        !gate.requested(),
        "no notice for a mic that was already shut"
    );
}
