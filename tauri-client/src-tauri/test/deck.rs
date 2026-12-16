use super::*;
use crate::recording::Indicator;

const DM: Ctx = Ctx {
    connected: true,
    dm: true,
    in_voice: true,
    indicator: Indicator::None,
};
fn with(indicator: Indicator) -> Ctx {
    Ctx { indicator, ..DM }
}

#[test]
fn every_action_has_the_name_the_deck_calls_it_by() {
    for name in [
        "toggle-recording-pause",
        "toggle-recording",
        "toggle-soundboard",
        "stop-sounds",
        "toggle-handouts",
        "toggle-loot",
    ] {
        assert!(DeckAction::from_name(name).is_some(), "{name}");
    }
    assert!(DeckAction::from_name("toggle-everything").is_none());
}

#[test]
fn pause_pauses_resumes_and_does_nothing_when_not_recording() {
    let a = DeckAction::ToggleRecordingPause;
    assert_eq!(plan(a, with(Indicator::Recording)), Step::Record("pause"));
    assert_eq!(plan(a, with(Indicator::Paused)), Step::Record("resume"));
    assert_eq!(plan(a, DM), Step::Nothing);
}

#[test]
fn recording_starts_in_a_call_and_stops_an_open_recording() {
    let a = DeckAction::ToggleRecording;
    assert_eq!(plan(a, DM), Step::Record("start"));
    assert_eq!(plan(a, with(Indicator::Recording)), Step::Record("stop"));
    assert_eq!(plan(a, with(Indicator::Paused)), Step::Record("stop"));
    let out = Ctx {
        in_voice: false,
        ..DM
    };
    assert_eq!(plan(a, out), Step::Nothing);
}

#[test]
fn a_player_gets_none_of_the_dms_buttons() {
    let player = Ctx { dm: false, ..DM };
    for a in [
        DeckAction::ToggleRecording,
        DeckAction::ToggleRecordingPause,
        DeckAction::ToggleSoundboard,
        DeckAction::StopSounds,
    ] {
        let ctx = Ctx {
            indicator: Indicator::Recording,
            ..player
        };
        assert_eq!(plan(a, ctx), Step::Nothing, "{a:?}");
    }
    assert_eq!(
        plan(DeckAction::ToggleHandouts, player),
        Step::Panel("handouts")
    );
    assert_eq!(
        plan(DeckAction::ToggleLoot, player),
        Step::Panel("inventory")
    );
}

#[test]
fn nothing_happens_while_disconnected() {
    let off = Ctx {
        connected: false,
        ..DM
    };
    for a in ALL {
        assert_eq!(plan(a, off), Step::Nothing, "{a:?}");
    }
}

#[test]
fn the_dm_gets_the_soundboard_and_the_table_wide_stop() {
    assert_eq!(
        plan(DeckAction::ToggleSoundboard, DM),
        Step::Panel("soundboard")
    );
    assert_eq!(plan(DeckAction::StopSounds, DM), Step::StopSounds);
}
