use super::*;

#[test]
fn an_online_player_goes_away_after_the_chosen_minutes() {
    assert_eq!(idle_step(Status::Online, 599, 10), IdleStep::Nothing);
    assert_eq!(idle_step(Status::Online, 600, 10), IdleStep::GoAway);
}

#[test]
fn zero_minutes_turns_the_timer_off() {
    assert_eq!(idle_step(Status::Online, 99_999, 0), IdleStep::Nothing);
}

#[test]
fn recent_input_while_away_is_back_and_old_input_is_not() {
    assert_eq!(idle_step(Status::Away, 3, 10), IdleStep::Back);
    assert_eq!(idle_step(Status::Away, 700, 10), IdleStep::Nothing);
}

#[test]
fn an_offline_player_is_left_alone() {
    assert_eq!(idle_step(Status::Offline, 99_999, 10), IdleStep::Nothing);
    assert_eq!(idle_step(Status::Offline, 0, 10), IdleStep::Nothing);
}

#[test]
fn the_default_is_ten_minutes_and_an_old_file_still_loads() {
    assert_eq!(AwayPrefs::default().away_minutes, 10);
    assert_eq!(
        serde_json::from_str::<AwayPrefs>("{}")
            .unwrap()
            .away_minutes,
        10
    );
}

#[test]
fn locking_and_unlocking_are_noticed_once_each() {
    assert_eq!(lock_step(false, true), LockStep::Locked);
    assert_eq!(lock_step(true, false), LockStep::Unlocked);
    assert_eq!(lock_step(false, false), LockStep::Nothing);
    assert_eq!(lock_step(true, true), LockStep::Nothing);
}

#[test]
fn the_mac_session_dictionary_says_whether_the_screen_is_locked() {
    let locked = "<key>CGSSessionScreenIsLocked</key>\n<true/>";
    let unlocked = "<key>kCGSSessionOnConsoleKey</key><true/>";
    assert!(ioreg_says_locked(locked));
    assert!(!ioreg_says_locked(unlocked));
    assert!(!ioreg_says_locked(
        "<key>CGSSessionScreenIsLocked</key><false/>"
    ));
}
