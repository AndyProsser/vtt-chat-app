use super::*;
use crate::recording::Indicator;
use crate::status::Status;

const DM: Ctx = Ctx {
    connected: true,
    dm: true,
    in_voice: true,
    indicator: Indicator::None,
    status: Status::Online,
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
        "toggle-away",
        "toggle-offline",
        "open-chat",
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
    // Hanging up (toggle-offline) still works without the table connection; it is tested below.
    for a in ALL
        .into_iter()
        .filter(|a| !matches!(a, DeckAction::ToggleOffline | DeckAction::OpenChat))
    {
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

fn at(status: Status) -> Ctx {
    Ctx { status, ..DM }
}

#[test]
fn away_toggles_between_online_and_away_and_does_nothing_offline() {
    let a = DeckAction::ToggleAway;
    assert_eq!(plan(a, at(Status::Online)), Step::SetStatus(Status::Away));
    assert_eq!(plan(a, at(Status::Away)), Step::SetStatus(Status::Online));
    assert_eq!(plan(a, at(Status::Offline)), Step::Nothing);
    let offline_unconnected = Ctx {
        connected: false,
        ..at(Status::Online)
    };
    assert_eq!(
        plan(
            a,
            Ctx {
                status: Status::Offline,
                ..offline_unconnected
            }
        ),
        Step::Nothing
    );
}

#[test]
fn offline_toggles_voice_for_everyone_not_just_the_dm() {
    let a = DeckAction::ToggleOffline;
    let player = |status| Ctx {
        dm: false,
        ..at(status)
    };
    assert_eq!(
        plan(a, player(Status::Offline)),
        Step::SetStatus(Status::Online)
    );
    assert_eq!(
        plan(a, player(Status::Online)),
        Step::SetStatus(Status::Offline)
    );
    assert_eq!(
        plan(a, player(Status::Away)),
        Step::SetStatus(Status::Offline)
    );
    let unconnected = |status| Ctx {
        connected: false,
        ..at(status)
    };
    assert_eq!(plan(a, unconnected(Status::Offline)), Step::Nothing);
    assert_eq!(
        plan(a, unconnected(Status::Online)),
        Step::SetStatus(Status::Offline)
    );
}

#[test]
fn open_chat_shows_the_main_window_in_any_state() {
    let a = DeckAction::OpenChat;
    for status in [Status::Online, Status::Away, Status::Offline] {
        for connected in [true, false] {
            let ctx = Ctx {
                connected,
                dm: false,
                ..at(status)
            };
            assert_eq!(plan(a, ctx), Step::OpenChat);
        }
    }
}
