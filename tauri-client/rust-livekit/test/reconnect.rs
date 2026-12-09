use super::*;

#[test]
fn backoff_doubles_then_caps() {
    let mut backoff = Backoff::new(Duration::from_secs(1), Duration::from_secs(10));
    let delays: Vec<u64> = (0..6).map(|_| backoff.next_delay(0.0).as_secs()).collect();
    assert_eq!(delays, vec![1, 2, 4, 8, 10, 10]);
}

#[test]
fn backoff_jitter_only_shortens_by_up_to_half() {
    let mut backoff = Backoff::new(Duration::from_secs(8), Duration::from_secs(30));
    assert_eq!(backoff.next_delay(1.0), Duration::from_secs(4));
    let mut backoff = Backoff::new(Duration::from_secs(8), Duration::from_secs(30));
    assert_eq!(backoff.next_delay(0.0), Duration::from_secs(8));
    // Out-of-range jitter is clamped, not trusted.
    let mut backoff = Backoff::new(Duration::from_secs(8), Duration::from_secs(30));
    assert_eq!(backoff.next_delay(5.0), Duration::from_secs(4));
}

#[test]
fn backoff_reset_starts_over() {
    let mut backoff = Backoff::default();
    backoff.next_delay(0.0);
    backoff.next_delay(0.0);
    backoff.reset();
    assert_eq!(backoff.next_delay(0.0), Duration::from_secs(1));
}

#[test]
fn backoff_does_not_overflow_after_many_failures() {
    let mut backoff = Backoff::default();
    for _ in 0..1_000 {
        assert!(backoff.next_delay(0.0) <= Duration::from_secs(30));
    }
}

#[test]
fn detects_a_resume_gap() {
    let start = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000);
    let tick = Duration::from_secs(5);
    let threshold = Duration::from_secs(10);
    // Normal tick, slightly late: not a resume.
    assert!(!gap_indicates_resume(
        start,
        start + Duration::from_secs(6),
        tick,
        threshold
    ));
    // Exactly at the limit: not a resume.
    assert!(!gap_indicates_resume(
        start,
        start + Duration::from_secs(15),
        tick,
        threshold
    ));
    // A long sleep: resume.
    assert!(gap_indicates_resume(
        start,
        start + Duration::from_secs(600),
        tick,
        threshold
    ));
}

#[test]
fn clock_stepping_backwards_is_not_a_resume() {
    let start = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000);
    assert!(!gap_indicates_resume(
        start,
        start - Duration::from_secs(30),
        Duration::from_secs(5),
        Duration::from_secs(10)
    ));
}

#[test]
fn only_a_long_sleep_ends_the_call() {
    let start = SystemTime::UNIX_EPOCH + Duration::from_secs(10_000);
    assert!(!slept_too_long(start, start + Duration::from_secs(599)));
    assert!(slept_too_long(start, start + Duration::from_secs(600)));
    assert!(!slept_too_long(start, start - Duration::from_secs(3_600)));
}

#[test]
fn a_brief_outage_is_rejoined_and_a_long_one_gives_up() {
    let lost = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000);
    assert!(!lost_too_long(lost, lost + Duration::from_secs(20)));
    assert!(lost_too_long(lost, lost + Duration::from_secs(90)));
    // A clock stepped back is not a long outage.
    assert!(!lost_too_long(lost, lost - Duration::from_secs(5)));
}
