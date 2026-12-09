//! Pure pieces of the auto-rejoin logic, kept free of I/O so they are unit-testable.

use std::time::{Duration, SystemTime};

/// Exponential backoff with a cap. `next_delay` takes the jitter as an argument (a fraction in
/// `0.0..=1.0`) so tests are deterministic; the caller supplies something cheap and random.
#[derive(Debug, Clone)]
pub struct Backoff {
    base: Duration,
    cap: Duration,
    attempt: u32,
}

impl Backoff {
    pub fn new(base: Duration, cap: Duration) -> Self {
        Self {
            base,
            cap,
            attempt: 0,
        }
    }

    /// Delay before the next attempt: `base * 2^attempt`, capped, then reduced by up to 50 % by
    /// `jitter` so a room full of clients dropped at once don't all retry in lock-step.
    pub fn next_delay(&mut self, jitter: f64) -> Duration {
        let exponent = self.attempt.min(16);
        self.attempt = self.attempt.saturating_add(1);
        let raw = self.base.saturating_mul(1u32 << exponent).min(self.cap);
        raw.mul_f64(1.0 - 0.5 * jitter.clamp(0.0, 1.0))
    }

    pub fn reset(&mut self) {
        self.attempt = 0;
    }
}

impl Default for Backoff {
    fn default() -> Self {
        Self::new(Duration::from_secs(1), Duration::from_secs(30))
    }
}

/// Did the machine sleep (or the process get frozen) between two heartbeat ticks?
///
/// A heartbeat that should fire every `tick` instead fires much later: the wall clock advanced by
/// far more than `tick`. After a gap like that the media connection is almost certainly dead even
/// if the SDK hasn't noticed yet, so the client tears down and rejoins immediately rather than
/// waiting for a timeout. A backwards clock step (NTP) is not a resume.
pub fn gap_indicates_resume(
    previous_tick: SystemTime,
    now: SystemTime,
    tick: Duration,
    threshold: Duration,
) -> bool {
    match now.duration_since(previous_tick) {
        Ok(elapsed) => elapsed > tick + threshold,
        Err(_) => false,
    }
}

/// A sleep this long ends the call instead of rejoining it: a laptop opened hours later must not come back with a
/// live microphone (0.8.1).
const SLEPT_TOO_LONG: Duration = Duration::from_secs(10 * 60);

/// How long voice keeps trying to rejoin after the network drops (a router restart, a switch from 5G to Wi-Fi) before
/// it gives up and the player goes Offline.
const NETWORK_LOST_GIVE_UP: Duration = Duration::from_secs(90);

/// Has voice been out of the room, trying to rejoin, long enough to give up? A brief glitch is rejoined by itself.
pub fn lost_too_long(lost_since: SystemTime, now: SystemTime) -> bool {
    now.duration_since(lost_since)
        .is_ok_and(|gone| gone >= NETWORK_LOST_GIVE_UP)
}

/// Was the machine asleep so long, between `last_awake` and `now`, that voice must not be rejoined? A network outage
/// does not count: the process stays awake through it, so `last_awake` keeps moving.
pub fn slept_too_long(last_awake: SystemTime, now: SystemTime) -> bool {
    now.duration_since(last_awake)
        .is_ok_and(|gone| gone >= SLEPT_TOO_LONG)
}

#[cfg(test)]
#[path = "../test/reconnect.rs"]
mod tests;
