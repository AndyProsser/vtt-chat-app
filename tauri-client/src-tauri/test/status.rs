use super::*;

const LIVE: Context = Context {
    user_muted: false,
    in_voice: true,
};
const MUTED: Context = Context {
    user_muted: true,
    in_voice: true,
};
const NOT_IN_VOICE: Context = Context {
    user_muted: true,
    in_voice: false,
};

#[test]
fn every_launch_starts_offline_and_does_not_join_voice() {
    assert_eq!(StatusModel::default().status(), Status::Offline);
}

#[test]
fn online_joins_voice_and_offline_leaves_it() {
    let mut m = StatusModel::default();
    assert_eq!(
        m.set(Status::Online, NOT_IN_VOICE, false),
        vec![Effect::ConnectVoice]
    );
    assert_eq!(
        m.set(Status::Offline, MUTED, false),
        vec![Effect::DisconnectVoice]
    );
    assert!(m.set(Status::Offline, NOT_IN_VOICE, false).is_empty());
}

#[test]
fn away_closes_an_open_microphone_and_online_reopens_it() {
    let mut m = StatusModel::default();
    m.set(Status::Online, NOT_IN_VOICE, false);
    assert_eq!(
        m.set(Status::Away, LIVE, false),
        vec![Effect::SetMuted(true)]
    );
    assert_eq!(
        m.set(Status::Online, MUTED, false),
        vec![Effect::SetMuted(false)]
    );
}

#[test]
fn a_microphone_that_was_already_muted_stays_muted_through_away() {
    let mut m = StatusModel::default();
    m.set(Status::Online, NOT_IN_VOICE, false);
    assert!(m.set(Status::Away, MUTED, false).is_empty());
    assert!(m.set(Status::Online, MUTED, false).is_empty());
}

#[test]
fn going_offline_from_away_forgets_the_old_microphone_state() {
    let mut m = StatusModel::default();
    m.set(Status::Online, NOT_IN_VOICE, false);
    m.set(Status::Away, LIVE, false);
    m.set(Status::Offline, MUTED, false);
    let join = m.set(Status::Online, NOT_IN_VOICE, false);
    assert_eq!(join, vec![Effect::ConnectVoice], "no surprise unmute");
}

#[test]
fn away_from_offline_joins_voice_muted() {
    let mut m = StatusModel::default();
    assert_eq!(
        m.set(Status::Away, NOT_IN_VOICE, false),
        vec![Effect::ConnectVoice]
    );
}

#[test]
fn activity_ends_an_automatic_away_but_never_a_chosen_one() {
    let mut auto = StatusModel::default();
    auto.set(Status::Online, NOT_IN_VOICE, false);
    auto.set(Status::Away, LIVE, true);
    assert_eq!(auto.activity(MUTED), vec![Effect::SetMuted(false)]);
    assert_eq!(auto.status(), Status::Online);

    let mut chosen = StatusModel::default();
    chosen.set(Status::Online, NOT_IN_VOICE, false);
    chosen.set(Status::Away, LIVE, false);
    assert!(chosen.activity(MUTED).is_empty());
    assert_eq!(chosen.status(), Status::Away);
}

#[test]
fn unmuting_while_away_means_back_online() {
    let mut m = StatusModel::default();
    m.set(Status::Online, NOT_IN_VOICE, false);
    m.set(Status::Away, LIVE, false);
    assert_eq!(m.unmute(), Some(Effect::SetMuted(false)));
    assert_eq!(m.status(), Status::Online);
    assert_eq!(m.unmute(), None, "an ordinary unmute is left to the caller");
}

#[test]
fn the_status_serialises_in_lowercase() {
    for s in [Status::Online, Status::Away, Status::Offline] {
        assert_eq!(
            serde_json::to_string(&s).unwrap(),
            format!("\"{}\"", s.as_str())
        );
    }
    assert_eq!(serde_json::to_string(&Status::Away).unwrap(), "\"away\"");
    assert_eq!(
        serde_json::from_str::<Status>("\"offline\"").unwrap(),
        Status::Offline
    );
}

#[test]
fn back_from_a_short_automatic_away_the_mic_reopens_but_not_from_a_long_one() {
    for (gone, reopened) in [(29, true), (31, false)] {
        let mut m = StatusModel::default();
        m.set(Status::Online, NOT_IN_VOICE, false);
        m.set(Status::Away, LIVE, true);
        m.away_for(Duration::from_secs(gone * 60));
        let effects = m.activity(MUTED);
        assert_eq!(effects.contains(&Effect::SetMuted(false)), reopened);
        assert_eq!(m.status(), Status::Online);
    }
}

#[test]
fn a_voice_lost_to_a_server_outage_is_restored_once() {
    let mut r = Restore::default();
    r.voice_lost(Status::Away, false, at(0));
    assert_eq!(r.server_back(at(60)), Some(Status::Away));
    assert_eq!(r.server_back(at(60)), None);
}

#[test]
fn nothing_is_restored_when_only_voice_failed_or_the_player_was_not_in() {
    let mut r = Restore::default();
    r.voice_lost(Status::Online, true, at(0));
    r.voice_lost(Status::Offline, false, at(0));
    assert_eq!(r.server_back(at(60)), None);
}

#[test]
fn choosing_a_status_during_the_outage_wins() {
    let mut r = Restore::default();
    r.voice_lost(Status::Online, false, at(0));
    r.chose();
    assert_eq!(r.server_back(at(60)), None);
}

#[test]
fn a_long_outage_does_not_open_the_microphone_on_its_own() {
    let mut r = Restore::default();
    r.voice_lost(Status::Online, false, at(0));
    assert_eq!(r.server_back(at(601)), None);
}

fn at(seconds: u64) -> std::time::SystemTime {
    std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(seconds)
}

/// A muted player holding push-to-talk has an open mic. Going Away must not remember that as "was open", or coming
/// back would open the mic with no key held.
#[test]
fn going_away_during_push_to_talk_does_not_reopen_the_mic_later() {
    let ptt = crate::ptt::Ptt::default();
    let gate = crate::mic_gate::MicGate::default();
    let mut status = StatusModel::default();
    let ctx = |gate: &crate::mic_gate::MicGate| Context {
        user_muted: gate.user_muted(),
        in_voice: true,
    };
    status.set(Status::Online, ctx(&gate), false);
    gate.set_user_muted(ptt.press(true).unwrap());

    if releases_talk(Status::Away) {
        gate.set_user_muted(ptt.release().unwrap());
    }
    status.set(Status::Away, ctx(&gate), true);
    let back = status.set(Status::Online, ctx(&gate), false);

    assert!(!back.contains(&Effect::SetMuted(false)), "{back:?}");
}
