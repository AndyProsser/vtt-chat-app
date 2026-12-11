//! What each stage of the capture chain does to the *shape* of a voice: band-by-band gain, in dB, relative
//! to the 1 kHz band (so a stage that only changes loudness shows as flat). No sound card or server.
//!
//!   cargo run --release --example voice_spectrum
//!
//! The voice is synthetic: a glottal pulse train (pitch 110 Hz, "low", or 200 Hz, "high") through four moving
//! formants, in syllables, with a fricative every fourth one. It is not a real voice, so read the numbers as
//! "this stage tilts the voice by about this much", not as a measurement of a person. Built 2026-12-11 to find
//! why the first table tests sounded "thin, like a cheap 1980s car radio".

use std::f32::consts::PI;

use rust_livekit::engine::denoise::{Denoiser, NoiseFilter};
use rust_livekit::engine::processing::{Processing, ProcessingOptions};
use rust_livekit::engine::voice_tone::{VoicePreset, VoiceTone};
use rust_livekit::voice_fx::BLOCK;

const SR: f32 = 48_000.0;
const BANDS: [f32; 16] = [
    100.0, 150.0, 200.0, 300.0, 500.0, 1_000.0, 2_000.0, 3_000.0, 4_000.0, 6_000.0, 8_000.0,
    10_000.0, 12_000.0, 14_000.0, 16_000.0, 18_000.0,
];

fn voice(len: usize, f0: f32, seed: u32) -> Vec<f32> {
    let formants = [
        (500.0, 80.0),
        (1500.0, 120.0),
        (2500.0, 160.0),
        (3500.0, 250.0),
    ];
    let mut state = vec![(0.0f32, 0.0f32); formants.len()];
    let (mut phase, mut seed) = (0.0f32, seed);
    let mut out: Vec<f32> = (0..len)
        .map(|i| {
            let t = i as f32 / SR;
            phase += f0 * (1.0 + 0.1 * (2.0 * PI * 1.3 * t).sin()) / SR;
            let pulse = if phase >= 1.0 {
                phase -= 1.0;
                1.0
            } else {
                0.0
            };
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let noise = (seed >> 8) as f32 / (1 << 23) as f32 - 1.0;
            let shift = 1.0 + 0.25 * (2.0 * PI * 0.7 * t).sin();
            let mut y = 0.0;
            for (k, (f, bw)) in formants.iter().enumerate() {
                let r = (-PI * bw / SR).exp();
                let a1 = 2.0 * r * (2.0 * PI * f * shift / SR).cos();
                let (y1, y2) = state[k];
                let v = pulse * (1.0 - r) * 4.0 + a1 * y1 - r * r * y2;
                state[k] = (v, y1);
                y += v / (k as f32 + 1.0);
            }
            let within = t % 0.33;
            let envelope = if within < 0.25 {
                (within * 40.0).min(1.0) * ((0.25 - within) * 40.0).min(1.0)
            } else {
                0.0
            };
            let fricative = if (t / 0.33) as usize % 4 == 3 {
                0.15 * noise
            } else {
                0.0
            };
            envelope * (0.5 * y + fricative)
        })
        .collect();
    let peak = out.iter().fold(0.0f32, |m, x| m.max(x.abs()));
    out.iter_mut().for_each(|x| *x = *x / peak * 0.3);
    out
}

/// Energy in a band around `hz` (two cascaded band-pass biquads, Q 1.4), skipping the first 0.5 s.
fn band_energy(x: &[f32], hz: f32) -> f64 {
    let w = 2.0 * PI * hz / SR;
    let alpha = w.sin() / 2.8;
    let a0 = 1.0 + alpha;
    let (b0, a1, a2) = (alpha / a0, -2.0 * w.cos() / a0, (1.0 - alpha) / a0);
    let mut z = [[0.0f32; 2]; 2];
    let mut stage = |k: usize, x: f32| {
        let y = b0 * x + z[k][0];
        z[k][0] = -a1 * y + z[k][1];
        z[k][1] = -b0 * x - a2 * y;
        y
    };
    x.iter()
        .enumerate()
        .map(|(i, s)| {
            let y = stage(0, *s);
            let y = stage(1, y);
            if i >= 24_000 {
                f64::from(y * y)
            } else {
                0.0
            }
        })
        .sum()
}

/// Lines `output` up with `input` (the stage's delay, found by cross-correlation) and prints the shape.
fn report(name: &str, input: &[f32], output: &[f32]) {
    let lag = (0..1_500)
        .max_by(|a, b| {
            let c = |l: usize| -> f32 { (48_000..96_000).map(|i| output[i + l] * input[i]).sum() };
            c(*a).total_cmp(&c(*b))
        })
        .unwrap_or(0);
    let out = &output[lag..];
    let inp = &input[..out.len()];
    let gains: Vec<f64> = BANDS
        .iter()
        .map(|hz| 10.0 * (band_energy(out, *hz) / band_energy(inp, *hz).max(1e-20)).log10())
        .collect();
    let reference = gains[5];
    print!("{name:<34}");
    for g in &gains {
        print!("{:>6.1}", g - reference);
    }
    println!();
}

fn blocks(input: &[f32], mut f: impl FnMut(&[f32]) -> Vec<f32>) -> Vec<f32> {
    input
        .as_chunks::<BLOCK>()
        .0
        .iter()
        .flat_map(|b| f(b.as_slice()))
        .collect()
}

fn apm(input: &[f32], options: ProcessingOptions, render: Option<&[f32]>) -> Vec<f32> {
    let mut p = Processing::new(options);
    p.set_delay_ms(20);
    input
        .as_chunks::<BLOCK>()
        .0
        .iter()
        .enumerate()
        .flat_map(|(i, block)| {
            let played =
                render.map_or(vec![0.0; BLOCK], |r| r[i * BLOCK..(i + 1) * BLOCK].to_vec());
            p.played(&played);
            p.clean(block.as_slice())
        })
        .collect()
}

fn main() {
    let off = ProcessingOptions {
        echo_cancellation: false,
        noise_suppression: false,
        gain_control: false,
        high_pass: false,
    };
    print!("{:<34}", "stage (dB vs 1 kHz)");
    for hz in BANDS {
        print!(
            "{:>6}",
            if hz >= 1_000.0 {
                format!("{}k", hz / 1_000.0)
            } else {
                format!("{hz}")
            }
        );
    }
    println!();
    for (who, f0) in [("low", 110.0), ("high", 200.0)] {
        let input = voice(48_000 * 8, f0, 7);
        let other = voice(48_000 * 8, 160.0, 99);
        println!("--- {who} voice ({f0} Hz)");
        report("APM nothing on", &input, &apm(&input, off, None));
        report(
            "APM high-pass",
            &input,
            &apm(
                &input,
                ProcessingOptions {
                    high_pass: true,
                    ..off
                },
                None,
            ),
        );
        let aec = ProcessingOptions {
            echo_cancellation: true,
            high_pass: true,
            ..off
        };
        report(
            "APM echo canc. (quiet speakers)",
            &input,
            &apm(&input, aec, None),
        );
        report(
            "APM echo canc. (others talking)",
            &input,
            &apm(&input, aec, Some(&other)),
        );
        let agc = ProcessingOptions {
            gain_control: true,
            ..aec
        };
        report(
            "APM echo canc. + auto gain",
            &input,
            &apm(&input, agc, Some(&other)),
        );
        let gain_only = ProcessingOptions {
            gain_control: true,
            ..off
        };
        report(
            "APM auto gain only (no echo canc.)",
            &input,
            &apm(&input, gain_only, Some(&other)),
        );
        let ns = ProcessingOptions {
            noise_suppression: true,
            ..aec
        };
        report("APM echo canc. + WebRTC NS", &input, &apm(&input, ns, None));
        for level in [
            NoiseFilter::Light,
            NoiseFilter::Standard,
            NoiseFilter::Strong,
        ] {
            let mut d = Denoiser::new(level);
            report(
                &format!("RNNoise {}", level.name()),
                &input,
                &blocks(&input, |b| d.process(b)),
            );
        }
        for preset in VoicePreset::all() {
            let mut t = VoiceTone::new(preset);
            report(
                &format!("tone {}", preset.name()),
                &input,
                &blocks(&input, |b| t.process(b)),
            );
        }
        let cleaned = apm(&input, agc, Some(&other));
        let mut d = Denoiser::new(NoiseFilter::Standard);
        let mut t = VoiceTone::new(VoicePreset::default());
        let full = blocks(&cleaned, |b| t.process(&d.process(b)));
        report("default chain (AEC+AGC+RNN+tone)", &input, &full);
        let cleaned = apm(&input, gain_only, Some(&other));
        let mut d = Denoiser::new(NoiseFilter::Standard);
        let mut t = VoiceTone::new(VoicePreset::default());
        let full = blocks(&cleaned, |b| t.process(&d.process(b)));
        report("headphones chain (AGC+RNN+tone)", &input, &full);
    }
}
