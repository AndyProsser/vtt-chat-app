use super::*;

#[test]
fn tells_a_quit_an_update_restart_and_a_crash_apart() {
    assert_eq!(classify_exit(true, Some(0)), ExitKind::Clean);
    assert_eq!(
        classify_exit(false, Some(RESTART_EXIT_CODE)),
        ExitKind::UpdateRestart
    );
    assert_eq!(classify_exit(false, Some(1)), ExitKind::Crash);
    assert_eq!(
        classify_exit(false, None),
        ExitKind::Crash,
        "killed by a signal"
    );
}

#[test]
fn backs_off_exponentially_then_caps() {
    let start = Instant::now();
    let mut history = Vec::new();
    let delays: Vec<_> = (0..5)
        .map(|i| next_step(&mut history, start + Duration::from_secs(i)))
        .collect();
    assert_eq!(
        delays,
        [1, 2, 4, 8, 16].map(|s| Next::Restart(Duration::from_secs(s)))
    );
}

#[test]
fn gives_up_after_too_many_crashes_in_the_window() {
    let start = Instant::now();
    let mut history = Vec::new();
    for i in 0..MAX_CRASHES as u64 {
        assert!(matches!(
            next_step(&mut history, start + Duration::from_secs(i)),
            Next::Restart(_)
        ));
    }
    assert_eq!(
        next_step(&mut history, start + Duration::from_secs(10)),
        Next::GiveUp
    );
}

#[test]
fn old_crashes_age_out_so_an_occasional_crash_restarts_quickly() {
    let start = Instant::now();
    let mut history = Vec::new();
    for day in 0..20u64 {
        assert_eq!(
            next_step(&mut history, start + Duration::from_secs(day * 86_400)),
            Next::Restart(Duration::from_secs(1))
        );
    }
}

#[test]
fn supervises_release_builds_and_when_forced_but_never_the_child_or_when_opted_out() {
    assert!(should_supervise(false, true, false, false));
    assert!(
        !should_supervise(false, false, false, false),
        "dev builds run plainly"
    );
    assert!(should_supervise(false, false, true, false));
    assert!(
        !should_supervise(true, true, true, false),
        "the child never supervises"
    );
    assert!(!should_supervise(false, true, true, true), "opt-out wins");
}
