use super::*;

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
        HotkeyAction::from_name("toggle_mute"),
        Some(HotkeyAction::ToggleMute)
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
fn without_the_server_nothing_can_open_the_microphone_but_everything_can_close_it() {
    use HotkeyAction::*;
    // Opening, or needing the server.
    assert!(blocked_while_down(PushToTalkPressed, false));
    assert!(blocked_while_down(ToggleMute, true), "an unmute");
    assert!(blocked_while_down(EndAside, false));
    assert!(blocked_while_down(OpenRecall, false));
    // Closing the mic must always work, or a drop mid-talk leaves it open.
    assert!(!blocked_while_down(PushToTalkReleased, false));
    assert!(!blocked_while_down(ToggleMute, false), "a mute");
    // Local.
    assert!(!blocked_while_down(TogglePanel, false));
}

#[test]
fn only_push_to_talk_acts_on_release() {
    use crate::keys::KeyAction;
    assert_eq!(
        action_for(KeyAction::PushToTalk, false),
        Some(HotkeyAction::PushToTalkReleased)
    );
    assert_eq!(action_for(KeyAction::ToggleMute, false), None);
    assert_eq!(
        action_for(KeyAction::ToggleMute, true),
        Some(HotkeyAction::ToggleMute)
    );
}
