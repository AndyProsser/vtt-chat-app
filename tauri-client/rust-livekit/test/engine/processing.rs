use super::*;

/// Deterministic noise with a speech-like on/off envelope (words and pauses), so the canceller has
/// something to learn from and silence to be judged against.
struct Talker {
    state: u32,
    t: usize,
}
impl Talker {
    fn new(seed: u32) -> Self {
        Self { state: seed, t: 0 }
    }
    fn block(&mut self) -> Vec<f32> {
        (0..BLOCK)
            .map(|_| {
                self.state = self.state.wrapping_mul(1664525).wrapping_add(1013904223);
                let noise = (self.state >> 8) as f32 / (1 << 23) as f32 - 1.0;
                // ~300 ms of voice, ~100 ms of pause; a slow low tone gives it some body.
                let on = (self.t / 4_800) % 4 != 3;
                let tone = (self.t as f32 * 2.0 * std::f32::consts::PI * 180.0 / 48_000.0).sin();
                self.t += 1;
                if on {
                    0.25 * noise + 0.2 * tone
                } else {
                    0.0
                }
            })
            .collect()
    }
}

fn rms(x: &[f32]) -> f32 {
    (x.iter().map(|s| s * s).sum::<f32>() / x.len().max(1) as f32).sqrt()
}

/// What the microphone hears of the speakers: the played sound, later and quieter.
struct Room {
    history: Vec<f32>,
    delay: usize,
    gain: f32,
}
impl Room {
    fn hear(&mut self, played: &[f32]) -> Vec<f32> {
        self.history.extend_from_slice(played);
        let end = self.history.len();
        (0..played.len())
            .map(|i| {
                let at = end - played.len() + i;
                at.checked_sub(self.delay)
                    .map_or(0.0, |j| self.history[j] * self.gain)
            })
            .collect()
    }
}

/// Plays `seconds` of a talker through a room into the microphone (nobody speaking near the mic)
/// and returns the level of what the processed microphone still contains over the last second.
fn residual_echo(options: ProcessingOptions, seconds: usize) -> (f32, f32) {
    let mut apm = Processing::new(options);
    apm.set_delay_ms(60);
    let mut far = Talker::new(7);
    let mut room = Room {
        history: Vec::new(),
        delay: 48 * 50, // 50 ms
        gain: 0.5,
    };
    let blocks = seconds * 100;
    let mut raw_tail = Vec::new();
    let mut clean_tail = Vec::new();
    for i in 0..blocks {
        let played = far.block();
        apm.played(&played);
        let mic = room.hear(&played);
        let clean = apm.clean(&mic);
        if i >= blocks - 100 {
            raw_tail.extend_from_slice(&mic);
            clean_tail.extend_from_slice(&clean);
        }
    }
    (rms(&raw_tail), rms(&clean_tail))
}

#[test]
fn with_echo_cancellation_the_speakers_are_mostly_removed_from_the_microphone() {
    let options = ProcessingOptions {
        echo_cancellation: true,
        noise_suppression: false,
        gain_control: false,
        high_pass: false,
    };
    let (raw, clean) = residual_echo(options, 12);
    eprintln!(
        "echo test: raw {raw:.4}, clean {clean:.4} ({:.1} dB)",
        20.0 * (clean / raw).log10()
    );
    assert!(
        raw > 0.05,
        "the room should be audible in the microphone: {raw}"
    );
    assert!(
        clean < raw * 0.25,
        "echo should drop by at least 12 dB: raw {raw}, clean {clean}"
    );
}

#[test]
fn without_it_the_echo_stays() {
    let options = ProcessingOptions {
        echo_cancellation: false,
        noise_suppression: false,
        gain_control: false,
        high_pass: false,
    };
    let (raw, clean) = residual_echo(options, 3);
    assert!(clean > raw * 0.8, "raw {raw}, clean {clean}");
}

#[test]
fn speech_next_to_the_microphone_survives_while_the_speakers_are_cancelled() {
    let mut apm = Processing::new(ProcessingOptions {
        echo_cancellation: true,
        noise_suppression: false,
        gain_control: false,
        high_pass: false,
    });
    apm.set_delay_ms(60);
    let mut far = Talker::new(7);
    let mut near = Talker::new(99);
    let mut room = Room {
        history: Vec::new(),
        delay: 48 * 50,
        gain: 0.5,
    };
    let (mut want, mut got) = (Vec::new(), Vec::new());
    for i in 0..1_500 {
        let played = far.block();
        apm.played(&played);
        let me = near.block();
        let echo = room.hear(&played);
        let mic: Vec<f32> = me.iter().zip(&echo).map(|(a, b)| a + b).collect();
        let clean = apm.clean(&mic);
        if i >= 1_000 {
            want.extend_from_slice(&me);
            got.extend_from_slice(&clean);
        }
    }
    // Not silenced: the near voice is still clearly there after the echo is taken out.
    assert!(
        rms(&got) > rms(&want) * 0.3,
        "want {} got {}",
        rms(&want),
        rms(&got)
    );
}
