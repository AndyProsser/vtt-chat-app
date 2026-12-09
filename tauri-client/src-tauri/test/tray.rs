use super::*;
use crate::status::Status;

#[test]
fn an_unread_dot_shows_at_the_top_right_only_when_there_is_something_unread() {
    let plain = render_icon_with(TrayState::Live, false);
    let dotted = render_icon_with(TrayState::Live, true);
    assert_eq!(plain, render_icon_with(TrayState::Live, false));
    let size = ICON_SIZE as usize;
    let at = |pixels: &[u8], x: usize, y: usize| {
        let i = (y * size + x) * 4;
        [pixels[i], pixels[i + 1], pixels[i + 2]]
    };
    let (x, y) = (size - 8, 8);
    assert_eq!(at(&dotted, x, y), UNREAD_COLOUR);
    assert_ne!(at(&plain, x, y), UNREAD_COLOUR);
    // The state badge, bottom right, is untouched by the dot.
    let (bx, by) = (size - 14, size - 14);
    assert_eq!(at(&dotted, bx, by), at(&plain, bx, by));
}

#[test]
fn the_tooltip_says_how_many_are_unread() {
    assert_eq!(tooltip_with(TrayState::Live, 0), "VTT Chat — live");
    assert_eq!(
        tooltip_with(TrayState::Live, 3),
        "VTT Chat — live · 3 unread"
    );
}

#[test]
fn the_mute_item_follows_the_mute_and_is_off_while_offline() {
    use crate::status::Status::{Away, Offline, Online};
    assert_eq!(
        menu_spec(Online, false),
        MenuSpec {
            mute_label: "Mute",
            mute_shown: true,
            recall: false
        }
    );
    assert_eq!(menu_spec(Away, true).mute_label, "Unmute");
    assert!(menu_spec(Away, true).mute_shown);
    assert!(!menu_spec(Offline, true).mute_shown);
}

#[test]
fn disconnected_beats_everything() {
    for indicator in [Indicator::None, Indicator::Recording, Indicator::Paused] {
        assert_eq!(tray_state(false, false, indicator), TrayState::Disconnected);
    }
}

#[test]
fn a_recording_is_shown_even_when_muted() {
    assert_eq!(
        tray_state(true, true, Indicator::Recording),
        TrayState::Recording
    );
    assert_eq!(
        tray_state(true, false, Indicator::Recording),
        TrayState::Recording
    );
    assert_eq!(tray_state(true, true, Indicator::Paused), TrayState::Paused);
}

#[test]
fn muted_or_live_when_nothing_is_recording() {
    assert_eq!(tray_state(true, true, Indicator::None), TrayState::Muted);
    assert_eq!(tray_state(true, false, Indicator::None), TrayState::Live);
}

#[test]
fn every_state_has_its_own_tooltip_and_icon() {
    let states = [
        TrayState::Disconnected,
        TrayState::Muted,
        TrayState::Live,
        TrayState::Recording,
        TrayState::Paused,
    ];
    for (i, a) in states.iter().enumerate() {
        for b in &states[i + 1..] {
            assert_ne!(a.tooltip(), b.tooltip());
            assert_ne!(
                render_icon_with(*a, false),
                render_icon_with(*b, false),
                "{a:?} vs {b:?}"
            );
        }
    }
}

#[test]
fn icons_are_the_right_size_and_not_blank() {
    let icon = render_icon_with(TrayState::Live, false);
    assert_eq!(icon.len(), (ICON_SIZE * ICON_SIZE * 4) as usize);
    assert!(icon.chunks(4).any(|p| p[3] == 0xff));
    assert!(
        icon.chunks(4).any(|p| p[3] == 0x00),
        "corners are transparent"
    );
}

fn pixel(icon: &[u8], x: u32, y: u32) -> [u8; 4] {
    let i = ((y * ICON_SIZE + x) * 4) as usize;
    [icon[i], icon[i + 1], icon[i + 2], icon[i + 3]]
}

/// The badge sits bottom-right; its centre is where the status colour shows.
const BADGE: (u32, u32) = (ICON_SIZE - 14, ICON_SIZE - 14);

#[test]
fn the_badge_shows_each_states_colour() {
    for (state, [r, g, b]) in [
        (TrayState::Live, [0x2e, 0xb8, 0x6c]),
        (TrayState::Muted, [0xe0, 0xa1, 0x2b]),
        (TrayState::Recording, [0xe5, 0x39, 0x35]),
        (TrayState::Disconnected, [0x8a, 0x8f, 0x98]),
    ] {
        assert_eq!(
            pixel(&render_icon_with(state, false), BADGE.0, BADGE.1),
            [r, g, b, 0xff],
            "{state:?}"
        );
    }
}

#[test]
fn a_paused_badge_is_hollow_where_recording_is_solid() {
    let paused = pixel(
        &render_icon_with(TrayState::Paused, false),
        BADGE.0,
        BADGE.1,
    );
    let recording = pixel(
        &render_icon_with(TrayState::Recording, false),
        BADGE.0,
        BADGE.1,
    );
    assert_ne!(paused, recording);
    assert_eq!(
        paused,
        [0x20, 0x20, 0x20, 0xff],
        "hollow shows the outline colour"
    );
}

#[test]
fn a_disconnected_logo_is_grey() {
    let icon = render_icon_with(TrayState::Disconnected, false);
    let mut checked = 0;
    for y in 0..ICON_SIZE {
        for x in 0..ICON_SIZE {
            let (dx, dy) = (x as f32 - BADGE.0 as f32, y as f32 - BADGE.1 as f32);
            if (dx * dx + dy * dy).sqrt() < 16.0 {
                continue; // the badge and its outline
            }
            let [r, g, b, a] = pixel(&icon, x, y);
            if a == 0xff {
                assert!(r == g && g == b, "({x},{y}) is coloured: {r},{g},{b}");
                checked += 1;
            }
        }
    }
    assert!(checked > 100, "the logo should cover plenty of pixels");
}

#[test]
fn a_live_logo_keeps_its_colour() {
    let icon = render_icon_with(TrayState::Live, false);
    let coloured = icon
        .chunks(4)
        .any(|p| p[3] == 0xff && !(p[0] == p[1] && p[1] == p[2]) && p[0] > 150 && p[1] < 80);
    assert!(
        coloured,
        "the dragon's red/orange should survive downscaling"
    );
}

#[test]
fn the_recall_item_shows_only_when_recall_is_available() {
    use crate::status::Status::Online;
    assert!(menu_spec_with_recall(Online, false, true).recall);
    assert!(!menu_spec_with_recall(Online, false, false).recall);
}

fn shown(entries: Vec<MenuEntry>) -> Vec<(&'static str, bool)> {
    entries.iter().map(|e| (e.label, e.enabled)).collect()
}

#[test]
fn the_dms_recording_menu_shows_in_voice_or_while_a_recording_is_open() {
    let entries = |indicator, in_voice| shown(recording_entries(indicator, in_voice, false));
    assert_eq!(
        entries(Indicator::None, true),
        vec![("Start recording", true)]
    );
    assert_eq!(
        entries(Indicator::Recording, true),
        vec![("Pause recording", true), ("Stop recording", true)]
    );
    assert_eq!(
        entries(Indicator::Paused, true),
        vec![("Resume recording", true), ("Stop recording", true)]
    );
    // Out of voice: nothing to start, but an open recording can still be stopped.
    assert!(entries(Indicator::None, false).is_empty());
    for indicator in [Indicator::Recording, Indicator::Paused] {
        assert_eq!(entries(indicator, false), entries(indicator, true));
    }
}

#[test]
fn end_session_is_in_the_recording_menu_only_after_a_recording_stops() {
    assert_eq!(
        shown(recording_entries(Indicator::None, true, true)),
        vec![("Start recording", true), ("End Session", true)]
    );
    for indicator in [Indicator::Recording, Indicator::Paused] {
        assert!(!shown(recording_entries(indicator, true, true))
            .iter()
            .any(|(label, _)| *label == "End Session"));
    }
    assert!(recording_entries(Indicator::None, false, true).is_empty());
}

#[test]
fn hang_up_is_there_in_voice_and_greyed_for_the_dm_while_recording() {
    let entries = |indicator, in_voice, dm| shown(voice_entries(indicator, in_voice, dm));
    for indicator in [Indicator::None, Indicator::Recording, Indicator::Paused] {
        assert_eq!(entries(indicator, true, false), vec![("Hang Up", true)]);
        assert!(entries(indicator, false, false).is_empty());
        assert!(entries(indicator, false, true).is_empty());
    }
    assert_eq!(
        entries(Indicator::None, true, true),
        vec![("Hang Up", true)]
    );
    assert_eq!(
        entries(Indicator::Recording, true, true),
        vec![("Hang Up", false)]
    );
    assert_eq!(
        entries(Indicator::Paused, true, true),
        vec![("Hang Up", false)]
    );
}

#[test]
fn every_tray_item_has_an_image() {
    for id in [
        MENU_SHOW,
        MENU_RECALL,
        MENU_STAY,
        MENU_REC_START,
        MENU_REC_PAUSE,
        MENU_REC_RESUME,
        MENU_REC_STOP,
        MENU_END_SESSION,
        MENU_HANG_UP,
        MENU_QUIT,
    ] {
        let png = menu_icon(id).unwrap_or_else(|| panic!("{id} has no image"));
        assert_eq!(&png[1..4], b"PNG", "{id}");
    }
    for png in [mute_icon(true), mute_icon(false)] {
        assert_eq!(&png[1..4], b"PNG");
    }
    assert_ne!(mute_icon(true), mute_icon(false));
    for i in [Indicator::None, Indicator::Recording, Indicator::Paused] {
        assert_eq!(&recording_icon(i)[1..4], b"PNG");
    }
    assert_ne!(
        recording_icon(Indicator::None),
        recording_icon(Indicator::Recording)
    );
    assert_ne!(
        recording_icon(Indicator::Paused),
        recording_icon(Indicator::Recording)
    );
    assert_eq!(recording_label(Indicator::Paused), "Recording paused");
    // The status you are in is a filled dot and the others a ring: the two images differ.
    for status in [Status::Online, Status::Away, Status::Offline] {
        assert_ne!(status_icon(status, true), status_icon(status, false));
        assert_eq!(&status_icon(status, true)[1..4], b"PNG");
    }
}
