use super::*;

#[test]
fn doubles_then_caps_and_resets() {
    let mut b = Backoff::new(Duration::from_secs(1), Duration::from_secs(10));
    let delays: Vec<u64> = (0..6).map(|_| b.next_delay(0.0).as_secs()).collect();
    assert_eq!(delays, vec![1, 2, 4, 8, 10, 10]);
    b.reset();
    assert_eq!(b.next_delay(0.0), Duration::from_secs(1));
}

#[test]
fn jitter_only_shortens_and_is_clamped() {
    let mut b = Backoff::new(Duration::from_secs(8), Duration::from_secs(30));
    assert_eq!(b.next_delay(1.0), Duration::from_secs(4));
    let mut b = Backoff::new(Duration::from_secs(8), Duration::from_secs(30));
    assert_eq!(b.next_delay(9.0), Duration::from_secs(4));
}
