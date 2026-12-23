use super::*;

#[test]
fn the_defaults_are_the_documented_ones() {
    let b = Bindings::defaults();
    let shown: Vec<String> = KeyAction::ALL
        .iter()
        .map(|a| b.get(*a).unwrap().to_string())
        .collect();
    assert_eq!(
        shown,
        [
            "Ctrl+Alt+V",
            "Ctrl+Shift+M",
            "Ctrl+Shift+P",
            "Ctrl+Shift+E",
            "Ctrl+Shift+R",
            "Ctrl+Shift+H",
            "Ctrl+Shift+Q"
        ]
    );
}

#[test]
fn a_chord_is_read_in_any_order_and_written_in_one() {
    assert_eq!(
        Chord::parse("shift+ctrl+m").unwrap().to_string(),
        "Ctrl+Shift+M"
    );
}

#[test]
fn typing_keys_need_a_real_modifier_but_function_keys_do_not() {
    assert_eq!(Chord::parse("V"), Err(KeyError::NeedsModifier));
    assert_eq!(Chord::parse("Shift+V"), Err(KeyError::NeedsModifier));
    assert!(Chord::parse("F13").is_ok());
    assert_eq!(Chord::parse("Ctrl+Enter"), Err(KeyError::Unknown));
    assert_eq!(Chord::parse("Ctrl"), Err(KeyError::Unknown));
    assert_eq!(Chord::parse("Ctrl+V+B"), Err(KeyError::Unknown));
}

#[test]
fn two_actions_cannot_share_a_key_and_a_cleared_one_frees_it() {
    let mut b = Bindings::defaults();
    let m = Chord::parse("Ctrl+Shift+M").unwrap();
    assert_eq!(
        b.set(KeyAction::PushToTalk, Some(m.clone())),
        Err(KeyError::Clash(KeyAction::ToggleMute))
    );
    b.set(KeyAction::ToggleMute, None).unwrap();
    assert_eq!(b.set(KeyAction::PushToTalk, Some(m)), Ok(()));
}

#[test]
fn a_damaged_or_partial_file_falls_back_entry_by_entry() {
    assert_eq!(Bindings::from_json("not json"), Bindings::defaults());
    let b = Bindings::from_json(
        r#"{"push-to-talk":"F9","toggle-mute":"nonsense","toggle-panel":null,"later":"F1"}"#,
    );
    assert_eq!(b.get(KeyAction::PushToTalk).unwrap().to_string(), "F9");
    assert_eq!(
        b.get(KeyAction::ToggleMute).unwrap().to_string(),
        "Ctrl+Shift+M"
    );
    assert_eq!(b.get(KeyAction::TogglePanel), None);
    assert_eq!(Bindings::from_json(&b.to_json()), b);
}

#[test]
fn a_clash_in_the_file_keeps_the_first() {
    let b = Bindings::from_json(r#"{"push-to-talk":"F9","toggle-mute":"F9"}"#);
    assert_eq!(b.get(KeyAction::PushToTalk).unwrap().to_string(), "F9");
    assert_eq!(b.get(KeyAction::ToggleMute), None);
}

#[test]
fn saved_keys_are_read_back_and_no_file_means_the_defaults() {
    let dir = tempfile::tempdir().unwrap();
    assert_eq!(load(dir.path()), Bindings::defaults());
    let mut b = Bindings::defaults();
    b.set(KeyAction::OpenRecall, None).unwrap();
    save(&dir.path().join("made"), &b).unwrap();
    assert_eq!(load(&dir.path().join("made")), b);
}

#[test]
fn portal_triggers_follow_the_shortcuts_spec() {
    assert_eq!(
        Chord::parse("Ctrl+Alt+V").unwrap().portal_trigger(),
        "CTRL+ALT+v"
    );
    assert_eq!(
        Chord::parse("Super+PageUp").unwrap().portal_trigger(),
        "LOGO+Page_Up"
    );
    assert_eq!(
        Chord::parse("Ctrl+Space").unwrap().portal_trigger(),
        "CTRL+space"
    );
}

#[test]
fn what_the_desktop_reports_is_made_readable() {
    assert_eq!(pretty_trigger("Press <Control><Alt>v"), "Ctrl+Alt+V");
    assert_eq!(
        pretty_trigger("Press <Shift><Control>space"),
        "Ctrl+Shift+Space"
    );
    assert_eq!(pretty_trigger("something else"), "something else");
}
