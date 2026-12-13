//! What each stage of the capture chain does to the *room*: whether the decay between words (the reverb
//! tail) is lifted next to the voice, taken away, or left alone. No sound card or server.
//!
//!   cargo run --release --example room_tail
//!
//! Built 2026-12-13 after Andy heard a "slight echo/hall quality" in the 0.8.4 voice test (heard there, so
//! no network and no echo path: what he heard is the chain's own treatment of the room). The voice is
//! synthetic (a speech-like burst with syllables) followed by a 0.4 s decay, in a quiet floor. Each row
//! says how many dB the tail moved *relative to the voice*; positive is more room, negative is less.

use std::f32::consts::PI;

use rust_livekit::engine::denoise::{Denoiser, NoiseFilter};
use rust_livekit::engine::processing::{Processing, ProcessingOptions};
use rust_livekit::engine::voice_tone::{VoicePreset, VoiceTone};
use rust_livekit::voice_fx::BLOCK;

const SR: usize = 48_000;
/// The burst: speech-like, syllable by syllable.
const BURST_MS: usize = 700;
/// The room after it: an exponential decay (T60 0.4 s) and then a quiet floor.
const TAIL_MS: usize = 1_500;
/// Level of the tail where the burst ends, below the voice (argument 1, default -18).
const TAIL_DB_DEFAULT: f32 = -18.0;
/// How long the room takes to fall by 60 dB (argument 2, default 400).
const T60_MS_DEFAULT: f32 = 400.0;

/// The room the run models: `room_tail [tail_db] [t60_ms]`.
fn room() -> (f32, f32) {
    let mut args = std::env::args().skip(1);
    let tail_db = args
        .next()
        .and_then(|a| a.parse().ok())
        .unwrap_or(TAIL_DB_DEFAULT);
    let t60_ms = args
        .next()
        .and_then(|a| a.parse().ok())
        .unwrap_or(T60_MS_DEFAULT);
    (tail_db, t60_ms)
}

fn voice_burst(len: usize) -> Vec<f32> {
    // 130 Hz with a little vibrato, four formants, 150 ms syllables with short gaps.
    let formants = [
        (520.0, 90.0),
        (1400.0, 130.0),
        (2600.0, 170.0),
        (3400.0, 250.0),
    ];
    let mut state = vec![(0.0f32, 0.0f32); formants.len()];
    let mut phase = 0.0f32;
    (0..len)
        .map(|i| {
            let t = i as f32 / SR as f32;
            phase += 130.0 * (1.0 + 0.02 * (2.0 * PI * 5.0 * t).sin()) / SR as f32;
            let pulse = if phase >= 1.0 {
                phase -= 1.0;
                1.0
            } else {
                0.0
            };
            let mut y = 0.0;
            for (k, (f, bw)) in formants.iter().enumerate() {
                let r = (-PI * bw / SR as f32).exp();
                let a1 = 2.0 * r * (2.0 * PI * f / SR as f32).cos();
                let (y1, y2) = state[k];
                let v = pulse * (1.0 - r) * 4.0 + a1 * y1 - r * r * y2;
                state[k] = (v, y1);
                y += v / (k as f32 + 1.0);
            }
            // 150 ms on, 40 ms off.
            let within = t % 0.19;
            let envelope = if within < 0.15 {
                (within * 300.0).min(1.0) * ((0.15 - within) * 300.0).min(1.0)
            } else {
                0.0
            };
            envelope * y
        })
        .collect()
}

fn room_tail(len: usize, seed: u32) -> Vec<f32> {
    // The room's answer to the burst: shaped noise, decaying at T60, with a quiet floor under it.
    let (tail_db, t60_ms) = room();
    let mut seed = seed;
    let decay_per_s = 60.0 / (t60_ms / 1_000.0);
    let mut low = 0.0f32;
    (0..len)
        .map(|i| {
            let t = i as f32 / SR as f32;
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let white = (seed >> 8) as f32 / (1 << 23) as f32 - 1.0;
            // A gentle low-pass, so the tail is voice-coloured rather than hiss.
            low = 0.85 * low + 0.15 * white;
            let level = 10f32.powf((tail_db - decay_per_s * t) / 20.0);
            low * level + 0.0005 * white
        })
        .collect()
}

fn signal() -> Vec<f32> {
    let burst_len = SR * BURST_MS / 1_000;
    let mut burst = voice_burst(burst_len);
    let peak = burst.iter().fold(0.0f32, |m, x| m.max(x.abs()));
    burst.iter_mut().for_each(|x| *x = *x / peak * 0.3);
    let mut out = burst;
    out.extend(room_tail(SR * TAIL_MS / 1_000, 11));
    out
}

/// RMS of a window, in dB.
fn rms_db(x: &[f32]) -> f64 {
    let sum: f64 = x.iter().map(|s| f64::from(*s) * f64::from(*s)).sum();
    10.0 * (sum / x.len().max(1) as f64).max(1e-20).log10()
}

/// Lines `output` up with `input` by cross-correlation over the burst, so a stage's delay (WebRTC, RNNoise's
/// 10 or 20 ms) does not read as a change of shape.
fn lag(input: &[f32], output: &[f32]) -> usize {
    (0..4_800)
        .max_by(|a, b| {
            let c = |l: usize| -> f32 {
                (9_600..19_200)
                    .map(|i| output.get(i + l).copied().unwrap_or(0.0) * input[i])
                    .sum()
            };
            c(*a).total_cmp(&c(*b))
        })
        .unwrap_or(0)
}

/// How much the tail moved against the voice, in dB. Positive is more room.
fn tail_change(input: &[f32], output: &[f32], lag: usize) -> f64 {
    let out = &output[lag.min(output.len().saturating_sub(1))..];
    if out.len() < 43_200 {
        return f64::NAN;
    }
    let burst = |x: &[f32]| rms_db(&x[4_800..14_400]);
    let tail = |x: &[f32]| rms_db(&x[33_600..43_200]);
    (tail(out) - burst(out)) - (tail(input) - burst(input))
}

/// The voice's own level, in dB against the input's. Louder is heard as richer, so it belongs beside the tail.
fn level_change(input: &[f32], output: &[f32], lag: usize) -> f64 {
    let out = &output[lag.min(output.len().saturating_sub(1))..];
    if out.len() < 14_400 {
        return f64::NAN;
    }
    rms_db(&out[4_800..14_400]) - rms_db(&input[4_800..14_400])
}

fn blocks(input: &[f32], mut f: impl FnMut(&[f32]) -> Vec<f32>) -> Vec<f32> {
    input
        .as_chunks::<BLOCK>()
        .0
        .iter()
        .flat_map(|b| f(b.as_slice()))
        .collect()
}

fn apm(input: &[f32], options: ProcessingOptions) -> Vec<f32> {
    let mut p = Processing::new(options);
    p.set_delay_ms(20);
    blocks(input, |b| p.clean(b))
}

fn main() {
    let input = signal();
    let input_tail = rms_db(&input[33_600..43_200]) - rms_db(&input[4_800..14_400]);
    println!(
        "tail vs voice: input {input_tail:+.1} dB. Each row is the change in that ratio (positive = more room).\n"
    );
    println!("{:<46}{:>9}{:>10}", "stage", "tail dB", "level dB");

    let off = ProcessingOptions {
        echo_cancellation: false,
        noise_suppression: false,
        gain_control: false,
        high_pass: false,
    };
    let headphones = ProcessingOptions {
        gain_control: true,
        high_pass: true,
        ..off
    };
    let speakers = ProcessingOptions {
        echo_cancellation: true,
        gain_control: true,
        high_pass: true,
        ..off
    };

    let row = |name: &str, output: &[f32]| {
        let lag = lag(&input, output);
        println!(
            "{:<46}{:>+9.1}{:>+10.1}",
            name,
            tail_change(&input, output, lag),
            level_change(&input, output, lag)
        );
    };

    row("APM nothing on", &apm(&input, off));
    row("APM auto gain only (headphones)", &apm(&input, headphones));
    row(
        "APM auto gain + echo canc. (speakers)",
        &apm(&input, speakers),
    );
    for level in [
        NoiseFilter::Light,
        NoiseFilter::Standard,
        NoiseFilter::Strong,
    ] {
        let mut d = Denoiser::new(level);
        row(
            &format!("RNNoise {}", level.name()),
            &blocks(&input, |b| d.process(b)),
        );
    }
    for preset in VoicePreset::all() {
        let mut t = VoiceTone::new(preset);
        row(
            &format!("tone {}", preset.name()),
            &blocks(&input, |b| t.process(b)),
        );
    }
    for level in [
        NoiseFilter::Light,
        NoiseFilter::Standard,
        NoiseFilter::Strong,
    ] {
        let cleaned = apm(&input, headphones);
        let mut d = Denoiser::new(level);
        let mut t = VoiceTone::new(VoicePreset::default());
        row(
            &format!("headphones chain, {} (AGC+HP+RNN+tone)", level.name()),
            &blocks(&cleaned, |b| t.process(&d.process(b))),
        );
    }
    let cleaned = apm(&input, speakers);
    let mut d = Denoiser::new(NoiseFilter::Standard);
    let mut t = VoiceTone::new(VoicePreset::default());
    row(
        "speakers chain, Standard (AEC+AGC+HP+RNN+tone)",
        &blocks(&cleaned, |b| t.process(&d.process(b))),
    );
}
