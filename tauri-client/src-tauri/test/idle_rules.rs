use super::*;

const MIN: u64 = 60;

fn rules() -> TableRules {
    TableRules::default()
}

/// In voice with two others since time 0, no recording, and the operator's default timings.
fn table() -> IdleRules {
    let mut model = IdleRules::default();
    model.set_rules(Some(rules()));
    model.set_in_voice(true, 0);
    model.set_others(2, 0);
    model
}

/// Ticks every five seconds from `from` to `to`, and returns what happened, with when.
fn run(model: &mut IdleRules, from: u64, to: u64) -> Vec<(u64, Action)> {
    let mut seen = Vec::new();
    let mut now = from;
    while now <= to {
        seen.extend(model.tick(now).into_iter().map(|a| (now, a)));
        now += 5;
    }
    seen
}

fn warned(reason: Reason, at: u64) -> (u64, Action) {
    (
        at,
        Action::Warn(Warning {
            reason,
            deadline: at + 60,
        }),
    )
}

#[test]
fn a_silent_night_warns_after_an_hour_and_hangs_up_a_minute_later() {
    let mut model = table();
    assert_eq!(
        run(&mut model, 0, 62 * MIN),
        vec![warned(Reason::Quiet, 60 * MIN), (61 * MIN, Action::HangUp)]
    );
}

#[test]
fn an_app_told_no_rules_never_warns_or_offers() {
    let mut model = IdleRules::default();
    model.set_in_voice(true, 0);
    model.set_dm(true);
    model.set_recording(Recording::Capturing, 10);
    model.set_recording(Recording::None, 20);
    assert_eq!(run(&mut model, 20, 24 * 60 * MIN), vec![]);
}

#[test]
fn speaking_cancels_the_silence_warning() {
    let mut model = table();
    run(&mut model, 0, 60 * MIN);
    model.set_speaking(true, 60 * MIN + 5);
    assert_eq!(run(&mut model, 60 * MIN + 5, 61 * MIN + 30), vec![]);
    assert_eq!(model.notices().warning, None);
}

#[test]
fn a_long_utterance_keeps_counting_as_speech() {
    let mut model = table();
    model.set_speaking(true, 0);
    assert_eq!(run(&mut model, 0, 90 * MIN), vec![]);
}

#[test]
fn staying_restarts_every_count() {
    let mut model = table();
    run(&mut model, 0, 60 * MIN);
    model.stay(60 * MIN + 10);
    assert_eq!(model.notices().warning, None);
    assert_eq!(
        run(&mut model, 60 * MIN + 10, 121 * MIN),
        vec![warned(Reason::Quiet, 120 * MIN + 10)]
    );
}

#[test]
fn silence_after_a_recording_stops_warns_after_ten_minutes() {
    let mut model = table();
    model.set_recording(Recording::Capturing, 10);
    model.set_recording(Recording::None, 100);
    let seen = run(&mut model, 100, 100 + 10 * MIN);
    assert_eq!(
        seen,
        vec![
            (130, Action::OfferHangUp),
            warned(Reason::QuietAfterStop, 100 + 10 * MIN),
        ]
    );
}

#[test]
fn the_session_over_offer_stays_until_a_recording_starts() {
    let mut model = table();
    model.set_recording(Recording::Capturing, 0);
    model.set_recording(Recording::None, 100);
    run(&mut model, 100, 140);
    assert!(model.notices().offer_hang_up);
    assert!(model.notices().after_recording);
    assert_eq!(run(&mut model, 145, 300), vec![]);
    assert!(model.notices().offer_hang_up);
    model.set_recording(Recording::Capturing, 350);
    assert!(!model.notices().offer_hang_up);
}

#[test]
fn being_alone_warns_after_five_minutes_and_company_cancels_it() {
    let mut model = table();
    model.set_others(0, 100);
    assert_eq!(
        run(&mut model, 100, 100 + 5 * MIN),
        vec![warned(Reason::Alone, 100 + 5 * MIN)]
    );
    model.set_others(1, 100 + 5 * MIN + 5);
    assert_eq!(run(&mut model, 100 + 5 * MIN + 5, 100 + 7 * MIN), vec![]);
    assert_eq!(model.notices().warning, None);
}

#[test]
fn automatic_away_warns_after_thirty_minutes_even_with_people_talking() {
    let mut model = table();
    model.set_speaking(true, 0);
    model.set_automatic_away(true, 100);
    let seen = run(&mut model, 100, 100 + 30 * MIN);
    assert_eq!(seen, vec![warned(Reason::Away, 100 + 30 * MIN)]);
    model.set_automatic_away(false, 100 + 30 * MIN + 5);
    run(&mut model, 100 + 30 * MIN + 5, 100 + 32 * MIN);
    assert_eq!(model.notices().warning, None);
}

#[test]
fn a_forgotten_mic_near_a_television_is_asked_if_still_there() {
    let mut model = table();
    model.set_speaking(true, 0);
    let seen = run(&mut model, 0, 6 * 60 * MIN + 61);
    assert_eq!(
        seen,
        vec![
            warned(Reason::StillThere, 6 * 60 * MIN),
            (6 * 60 * MIN + 60, Action::HangUp),
        ]
    );
}

#[test]
fn still_there_comes_sooner_after_a_stop() {
    let mut model = table();
    model.set_speaking(true, 0);
    model.set_recording(Recording::Capturing, 0);
    model.set_recording(Recording::None, 100);
    let seen = run(&mut model, 100, 100 + 120 * MIN);
    assert_eq!(
        seen.last(),
        Some(&warned(Reason::StillThere, 100 + 120 * MIN))
    );
}

#[test]
fn nobody_is_hung_up_while_a_recording_is_open() {
    for state in [Recording::Capturing, Recording::Paused] {
        let mut model = table();
        model.set_others(0, 0);
        model.set_recording(state, 0);
        assert_eq!(run(&mut model, 0, 10 * 60 * MIN), vec![]);
    }
}

#[test]
fn a_recording_starting_cancels_any_countdown() {
    let mut model = table();
    run(&mut model, 0, 60 * MIN);
    model.set_recording(Recording::Capturing, 60 * MIN + 5);
    assert_eq!(model.notices().warning, None);

    let mut model = table();
    model.dm_hang_up(60, 10);
    model.tick(10);
    model.set_recording(Recording::Capturing, 20);
    assert_eq!(model.notices().warning, None);
    assert_eq!(run(&mut model, 20, 200), vec![]);
}

#[test]
fn the_dm_hanging_up_the_table_counts_everyone_down() {
    let mut model = table();
    model.dm_hang_up(60, 100);
    model.set_speaking(true, 100);
    assert_eq!(
        run(&mut model, 100, 170),
        vec![warned(Reason::DmHangUp, 100), (160, Action::HangUp)]
    );
}

#[test]
fn a_player_who_stays_keeps_the_hang_up_offer_and_is_not_asked_again() {
    let mut model = table();
    model.set_recording(Recording::Capturing, 0);
    model.set_recording(Recording::None, 100);
    model.dm_hang_up(60, 105);
    model.tick(105);
    model.stay(110);
    assert_eq!(model.notices().warning, None);
    assert!(model.notices().offer_hang_up);
    run(&mut model, 110, 195);
    model.dm_hang_up(60, 200);
    assert_eq!(run(&mut model, 200, 300), vec![]);
    // The walk-away timers still apply: ten quiet minutes from "Stay".
    assert_eq!(
        run(&mut model, 305, 110 + 10 * MIN),
        vec![warned(Reason::QuietAfterStop, 110 + 10 * MIN)]
    );

    // Another recording, and the next End Session asks again.
    model.set_recording(Recording::Capturing, 720);
    model.set_recording(Recording::None, 730);
    model.dm_hang_up(60, 730);
    assert_eq!(model.tick(730), vec![warned(Reason::DmHangUp, 730).1]);
}

#[test]
fn staying_on_a_night_with_no_recording_leaves_the_hang_up_offer() {
    let mut model = table();
    model.dm_hang_up(60, 100);
    model.tick(100);
    model.stay(110);
    assert!(model.notices().offer_hang_up);
    assert!(!model.notices().after_recording);
}

#[test]
fn the_dm_is_not_counted_down_by_their_own_end_session() {
    let mut model = table();
    model.set_dm(true);
    model.dm_hang_up(60, 100);
    assert_eq!(run(&mut model, 100, 200), vec![]);
}

#[test]
fn someone_not_in_voice_is_never_warned() {
    let mut model = table();
    model.set_in_voice(false, 10);
    model.dm_hang_up(60, 20);
    assert_eq!(run(&mut model, 20, 24 * 60 * MIN), vec![]);
}

#[test]
fn leaving_clears_everything_and_a_later_join_starts_afresh() {
    let mut model = table();
    model.set_recording(Recording::Capturing, 0);
    model.set_recording(Recording::None, 10);
    run(&mut model, 10, 60);
    model.set_in_voice(false, 60);
    assert_eq!(model.notices(), Notices::default());
    // Next evening: yesterday's stop no longer shortens the timings.
    model.set_in_voice(true, 90_000);
    assert_eq!(run(&mut model, 90_000, 90_000 + 15 * MIN), vec![]);
}

#[test]
fn a_computer_that_slept_does_not_count_the_sleep() {
    let mut model = table();
    run(&mut model, 0, 55 * MIN);
    // Nine minutes asleep: shorter than the rule that leaves voice.
    assert_eq!(run(&mut model, 64 * MIN, 68 * MIN), vec![]);
    assert_eq!(
        run(&mut model, 68 * MIN + 5, 69 * MIN),
        vec![warned(Reason::Quiet, 69 * MIN)]
    );
}

#[test]
fn a_countdown_slept_through_starts_over() {
    let mut model = table();
    run(&mut model, 0, 60 * MIN);
    let seen = model.tick(65 * MIN);
    assert_eq!(seen, vec![]);
    assert_eq!(model.notices().warning.map(|w| w.deadline), Some(66 * MIN));
}

#[test]
fn a_dm_talking_over_a_paused_recording_is_offered_resume() {
    let mut model = table();
    model.set_dm(true);
    model.set_recording(Recording::Paused, 0);
    assert_eq!(run(&mut model, 0, 100), vec![]);
    model.set_self_speaking(true, 100);
    model.set_self_speaking(false, 102);
    assert_eq!(run(&mut model, 105, 140), vec![(130, Action::OfferResume)]);
    model.dismiss_resume(140);
    assert!(!model.notices().offer_resume);
    assert_eq!(
        run(&mut model, 145, 140 + 10 * MIN),
        vec![(140 + 10 * MIN, Action::OfferResume)]
    );
    model.set_recording(Recording::Capturing, 800);
    assert!(!model.notices().offer_resume);
}

#[test]
fn only_the_dm_is_offered_resume() {
    let mut model = table();
    model.set_recording(Recording::Paused, 0);
    model.set_self_speaking(true, 0);
    assert_eq!(run(&mut model, 0, 200), vec![]);
}

#[test]
fn a_rule_set_to_zero_is_off() {
    let mut model = table();
    model.set_rules(Some(TableRules {
        quiet_minutes: 0,
        still_there_minutes: 0,
        hangup_banner_seconds: 0,
        ..rules()
    }));
    assert_eq!(run(&mut model, 0, 24 * 60 * MIN), vec![]);
}

#[test]
fn the_rules_read_the_servers_names() {
    let parsed: TableRules = serde_json::from_value(serde_json::json!({
        "hangupBannerSeconds": 1, "quietAfterStopMinutes": 2, "aloneMinutes": 3,
        "quietMinutes": 4, "awayMinutes": 5, "stillThereAfterStopMinutes": 6,
        "stillThereMinutes": 7, "pauseWhenQuietMinutes": 8
    }))
    .unwrap();
    assert_eq!(parsed.quiet_after_stop_minutes, 2);
    assert_eq!(parsed.still_there_minutes, 7);
}

#[test]
fn a_stopped_recording_is_remembered_until_the_next_one_or_leaving() {
    let mut model = table();
    assert!(!model.recording_stopped());
    model.set_recording(Recording::Capturing, 10);
    assert!(!model.recording_stopped());
    model.set_recording(Recording::None, 20);
    assert!(model.recording_stopped());
    model.set_recording(Recording::Capturing, 30);
    assert!(!model.recording_stopped());
    model.set_recording(Recording::None, 40);
    model.set_in_voice(false, 50);
    model.set_in_voice(true, 60);
    assert!(!model.recording_stopped());
}
