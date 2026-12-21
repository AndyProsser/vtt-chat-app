use super::*;

#[test]
fn push_to_talk_opens_on_press_and_closes_on_release() {
    assert_eq!(
        mute_state_for(HotkeyAction::PushToTalkPressed, true),
        Some(false)
    );
    assert_eq!(
        mute_state_for(HotkeyAction::PushToTalkReleased, false),
        Some(true)
    );
}

/// Both delivery paths can fire for one physical keypress on Windows/X11, so repeats must
/// converge on the same state rather than flip it.
#[test]
fn push_to_talk_is_idempotent() {
    assert_eq!(
        mute_state_for(HotkeyAction::PushToTalkPressed, false),
        Some(false)
    );
    assert_eq!(
        mute_state_for(HotkeyAction::PushToTalkReleased, true),
        Some(true)
    );
}

#[test]
fn toggle_mute_inverts_current_state() {
    assert_eq!(mute_state_for(HotkeyAction::ToggleMute, true), Some(false));
    assert_eq!(mute_state_for(HotkeyAction::ToggleMute, false), Some(true));
}

#[test]
fn panel_toggle_does_not_touch_the_microphone() {
    assert_eq!(mute_state_for(HotkeyAction::TogglePanel, true), None);
    assert_eq!(mute_state_for(HotkeyAction::TogglePanel, false), None);
}

#[test]
fn parses_known_action_names() {
    assert_eq!(
        HotkeyAction::from_name("push_to_talk_pressed"),
        Some(HotkeyAction::PushToTalkPressed)
    );
    assert_eq!(
        HotkeyAction::from_name("toggle_panel"),
        Some(HotkeyAction::TogglePanel)
    );
}

#[test]
fn rejects_unknown_action_names() {
    assert_eq!(HotkeyAction::from_name(""), None);
    assert_eq!(HotkeyAction::from_name("unmute"), None);
    assert_eq!(HotkeyAction::from_name("PushToTalkPressed"), None);
}

#[test]
fn end_aside_never_touches_the_microphone_and_is_found_by_name() {
    assert_eq!(mute_state_for(HotkeyAction::EndAside, true), None);
    assert_eq!(mute_state_for(HotkeyAction::EndAside, false), None);
    assert_eq!(
        HotkeyAction::from_name("end_aside"),
        Some(HotkeyAction::EndAside)
    );
}

#[test]
fn open_recall_is_a_named_action() {
    assert_eq!(
        HotkeyAction::from_name("open_recall"),
        Some(HotkeyAction::OpenRecall)
    );
}

#[test]
fn only_toggling_the_panel_works_without_the_server() {
    use HotkeyAction::*;
    for action in [
        PushToTalkPressed,
        PushToTalkReleased,
        ToggleMute,
        EndAside,
        OpenRecall,
    ] {
        assert!(action.needs_server(), "{action:?}");
    }
    assert!(!TogglePanel.needs_server());
}
