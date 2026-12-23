use std::collections::HashMap;

use ashpd::zbus::Message;
use ashpd::zvariant::{ObjectPath, Value};

use super::*;

fn signal(member: &str, id: &str) -> Message {
    let session = ObjectPath::try_from("/org/freedesktop/portal/desktop/session/a").unwrap();
    Message::signal(
        "/org/freedesktop/portal/desktop",
        "org.freedesktop.portal.GlobalShortcuts",
        member,
    )
    .unwrap()
    .build(&(session, id, 7_u64, HashMap::<&str, Value>::new()))
    .unwrap()
}

/// Press and release come off one stream, so they are handled in the order they happened. Two streams could hand
/// over a quick tap release-first and leave the microphone open.
#[test]
fn one_stream_says_which_way_the_key_went() {
    assert!(matches!(
        heard(&signal("Activated", "push-to-talk")),
        Some(Heard::Key(id, true)) if id == "push-to-talk"
    ));
    assert!(matches!(
        heard(&signal("Deactivated", "push-to-talk")),
        Some(Heard::Key(id, false)) if id == "push-to-talk"
    ));
    assert!(heard(&signal("Something", "push-to-talk")).is_none());
}

#[test]
fn a_refusal_is_explained() {
    assert!(why("Portal request cancelled").contains("dialog was closed"));
    assert!(why("anything else").contains("anything else"));
}

/// The desktop repeats "pressed" about thirty times a second while a key is held. Passed on, a held mute key would
/// flip the microphone that often and could leave it open.
#[test]
fn a_held_key_is_pressed_once() {
    let mut down = Down::default();
    assert!(down.passes("toggle-mute", true));
    assert!(!down.passes("toggle-mute", true));
    assert!(!down.passes("toggle-mute", true));
    assert!(down.passes("open-recall", true), "another key is its own");
    assert!(down.passes("toggle-mute", false), "a release always passes");
    assert!(down.passes("toggle-mute", true), "the next press counts");
}

/// Only GNOME's page is known to work.
#[test]
fn only_gnome_has_a_page_to_open() {
    assert!(is_gnome("GNOME"));
    assert!(is_gnome("ubuntu:GNOME"));
    assert!(!is_gnome("KDE"));
    assert!(!is_gnome(""));
}
