use super::*;
use crate::status::Status;

#[test]
fn an_unread_dot_shows_at_the_top_right_only_when_there_is_something_unread() {
    let plain = render_icon_with(TrayState::InCall, false, false);
    let dotted = render_icon_with(TrayState::InCall, false, true);
    assert_eq!(plain, render_icon_with(TrayState::InCall, false, false));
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
    assert_eq!(
        tooltip_for(TrayState::InCall, false, 0),
        "VTT Chat — in a call"
    );
    assert_eq!(
        tooltip_for(TrayState::InCall, false, 3),
        "VTT Chat — in a call · 3 unread"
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

const INDICATORS: [Indicator; 3] = [Indicator::None, Indicator::Recording, Indicator::Paused];

#[test]
fn disconnected_beats_everything() {
    for indicator in INDICATORS {
        for in_voice in [false, true] {
            assert_eq!(
                tray_state(false, in_voice, Status::Online, indicator),
                TrayState::Disconnected
            );
        }
    }
}

#[test]
fn a_recording_is_red_whatever_else_is_going_on() {
    for status in [Status::Online, Status::Away, Status::Offline] {
        for in_voice in [false, true] {
            assert_eq!(
                tray_state(true, in_voice, status, Indicator::Recording),
                TrayState::Recording
            );
            assert_eq!(
                tray_state(true, in_voice, status, Indicator::Paused),
                TrayState::Paused
            );
        }
    }
}

#[test]
fn green_in_a_call_grey_when_not_amber_when_away() {
    let state = |in_voice, status| tray_state(true, in_voice, status, Indicator::None);
    assert_eq!(state(true, Status::Online), TrayState::InCall);
    assert_eq!(state(true, Status::Away), TrayState::Away);
    assert_eq!(state(false, Status::Offline), TrayState::NotInCall);
    // Still joining, or the join failed: not in a call, whatever the status says.
    assert_eq!(state(false, Status::Online), TrayState::NotInCall);
    assert_eq!(state(false, Status::Away), TrayState::NotInCall);
}

#[test]
fn you_can_only_be_muted_in_a_call() {
    assert!(shows_muted(true, true));
    assert!(!shows_muted(true, false));
    assert!(!shows_muted(false, true));
}

const STATES: [TrayState; 6] = [
    TrayState::Disconnected,
    TrayState::NotInCall,
    TrayState::InCall,
    TrayState::Away,
    TrayState::Recording,
    TrayState::Paused,
];

#[test]
fn every_state_has_its_own_tooltip_and_icon() {
    for (i, a) in STATES.iter().enumerate() {
        for b in &STATES[i + 1..] {
            assert_ne!(a.tooltip(), b.tooltip());
            assert_ne!(
                render_icon_with(*a, false, false),
                render_icon_with(*b, false, false),
                "{a:?} vs {b:?}"
            );
        }
    }
}

#[test]
fn muted_is_a_slash_through_the_dot_on_the_same_colour() {
    for state in [TrayState::InCall, TrayState::Away, TrayState::Recording] {
        let open = render_icon_with(state, false, false);
        let muted = render_icon_with(state, true, false);
        let (x, y) = BADGE;
        // The slash runs bottom-left to top-right, through the centre.
        for d in [-6i32, 0, 6] {
            let (sx, sy) = ((x as i32 + d) as u32, (y as i32 - d) as u32);
            assert_eq!(pixel(&muted, sx, sy), [0xff, 0xff, 0xff, 0xff], "{state:?}");
        }
        // Either side of it, the state's colour is still there.
        assert_eq!(
            pixel(&muted, x - 6, y - 6),
            pixel(&open, x - 6, y - 6),
            "{state:?}"
        );
        assert_eq!(
            pixel(&muted, x + 6, y + 6),
            pixel(&open, x + 6, y + 6),
            "{state:?}"
        );
    }
}

#[test]
fn the_tooltip_says_when_you_are_muted() {
    assert_eq!(
        tooltip_for(TrayState::InCall, true, 0),
        "VTT Chat — in a call, muted"
    );
    assert_eq!(
        tooltip_for(TrayState::Recording, true, 2),
        "VTT Chat — this session is being recorded, muted · 2 unread"
    );
}

#[test]
fn icons_are_the_right_size_and_not_blank() {
    let icon = render_icon_with(TrayState::InCall, false, false);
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
        (TrayState::InCall, [0x2e, 0xb8, 0x6c]),
        (TrayState::Away, [0xe0, 0xa1, 0x2b]),
        (TrayState::Recording, [0xe5, 0x39, 0x35]),
        (TrayState::NotInCall, [0x8a, 0x8f, 0x98]),
        (TrayState::Disconnected, [0x8a, 0x8f, 0x98]),
    ] {
        assert_eq!(
            pixel(&render_icon_with(state, false, false), BADGE.0, BADGE.1),
            [r, g, b, 0xff],
            "{state:?}"
        );
    }
}

#[test]
fn a_paused_badge_is_hollow_where_recording_is_solid() {
    let paused = pixel(
        &render_icon_with(TrayState::Paused, false, false),
        BADGE.0,
        BADGE.1,
    );
    let recording = pixel(
        &render_icon_with(TrayState::Recording, false, false),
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
    let icon = render_icon_with(TrayState::Disconnected, false, false);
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
    let icon = render_icon_with(TrayState::InCall, false, false);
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

#[test]
fn with_the_server_down_only_show_and_quit_still_answer() {
    for id in [MENU_SHOW, MENU_QUIT] {
        assert!(item_usable(id, true), "{id}");
    }
    for id in [
        MENU_TOGGLE_MUTE,
        MENU_RECALL,
        MENU_ONLINE,
        MENU_AWAY,
        MENU_OFFLINE,
        MENU_STAY,
        MENU_REC_START,
        MENU_REC_PAUSE,
        MENU_REC_RESUME,
        MENU_REC_STOP,
        MENU_HANG_UP,
        MENU_END_SESSION,
    ] {
        assert!(!item_usable(id, true), "{id}");
        assert!(item_usable(id, false), "{id}");
    }
}
