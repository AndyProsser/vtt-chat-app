use super::super::processing::ProcessingOptions;
use super::*;

fn off() -> ProcessingOptions {
    ProcessingOptions {
        echo_cancellation: false,
        noise_suppression: false,
        gain_control: false,
        high_pass: false,
    }
}

fn pipeline(options: ProcessingOptions) -> (CapturePipeline, Level, Arc<Mutex<Processing>>) {
    let processing = Arc::new(Mutex::new(Processing::new(options)));
    let level = Level::default();
    (
        CapturePipeline::new(processing.clone(), level.clone()),
        level,
        processing,
    )
}

fn sine(amp: f32, freq: f32, start: usize) -> Vec<f32> {
    (0..BLOCK)
        .map(|i| amp * (2.0 * std::f32::consts::PI * freq * (start + i) as f32 / 48_000.0).sin())
        .collect()
}

fn peak(x: &[f32]) -> f32 {
    x.iter().fold(0.0f32, |m, s| m.max(s.abs()))
}

#[test]
fn microphone_gain_scales_the_sound_and_never_clips() {
    let (mut p, _, _) = pipeline(off());
    let quiet = sine(0.1, 300.0, 0);
    p.set_gain(2.0);
    let mut out = Vec::new();
    for i in 0..5 {
        out = p.process(&sine(0.1, 300.0, i * BLOCK));
    }
    assert!(
        (peak(&out) - 0.2).abs() < 0.02,
        "doubled: {} vs {}",
        peak(&out),
        peak(&quiet)
    );
    p.set_gain(4.0);
    assert!(peak(&p.process(&sine(0.9, 300.0, 0))) <= 1.0);
    p.set_gain(99.0);
    p.set_gain(0.0);
    assert!(p
        .process(&sine(0.5, 300.0, 0))
        .iter()
        .all(|s| s.abs() < 1e-3));
}

#[test]
fn the_level_meter_follows_loudness_and_falls_away_slowly() {
    let (mut p, level, _) = pipeline(off());
    assert_eq!(level.get(), 0.0);
    p.process(&sine(0.5, 300.0, 0));
    let loud = level.get();
    assert!(loud > 0.8 && loud <= 1.0, "−6 dB should read high: {loud}");
    p.process(&vec![0.0; BLOCK]);
    let after = level.get();
    assert!(after < loud && after > loud * 0.5, "falls gently: {after}");
    for _ in 0..200 {
        p.process(&vec![0.0; BLOCK]);
    }
    assert!(level.get() < 0.01);
}

#[test]
fn a_character_voice_is_applied_and_switching_back_restores_the_plain_voice() {
    let (mut p, _, _) = pipeline(off());
    p.set_voice(Voice::from_name("giant").unwrap());
    assert_eq!(p.voice(), Voice::from_name("giant").unwrap());
    assert!(p.latency_ms() > 0.0);
    p.set_voice(Voice::NORMAL);
    assert_eq!(p.latency_ms(), 0.0);
    let input = sine(0.3, 300.0, 0);
    let out = p.process(&input);
    assert!(out.iter().zip(&input).all(|(a, b)| (a - b).abs() < 2e-4));
}

/// The point of the whole design: with a character voice on, the speakers are still cancelled.
#[test]
fn echo_is_cancelled_even_while_a_character_voice_is_on() {
    fn residual(echo_cancellation: bool) -> f32 {
        let mut options = off();
        options.echo_cancellation = echo_cancellation;
        let (mut p, _, processing) = pipeline(options);
        processing.lock().unwrap().set_delay_ms(60);
        p.set_voice(Voice::from_name("giant").unwrap());
        let mut state = 7u32;
        let mut history: Vec<f32> = Vec::new();
        let mut tail = Vec::new();
        for b in 0..1_200usize {
            let played: Vec<f32> = (0..BLOCK)
                .map(|i| {
                    state = state.wrapping_mul(1664525).wrapping_add(1013904223);
                    let noise = (state >> 8) as f32 / (1 << 23) as f32 - 1.0;
                    let on = ((b * BLOCK + i) / 4_800) % 4 != 3;
                    if on {
                        0.3 * noise
                    } else {
                        0.0
                    }
                })
                .collect();
            processing.lock().unwrap().played(&played);
            history.extend_from_slice(&played);
            let end = history.len();
            let mic: Vec<f32> = (0..BLOCK)
                .map(|i| {
                    (end - BLOCK + i)
                        .checked_sub(48 * 50)
                        .map_or(0.0, |j| history[j] * 0.5)
                })
                .collect();
            let out = p.process(&mic);
            if b >= 1_100 {
                tail.extend(out);
            }
        }
        (tail.iter().map(|s| s * s).sum::<f32>() / tail.len() as f32).sqrt()
    }
    let with = residual(true);
    let without = residual(false);
    assert!(
        without > 0.03,
        "the echo should be audible without it: {without}"
    );
    assert!(with < without * 0.25, "with {with}, without {without}");
}

/// The meter shows what other people hear, not the raw microphone: sound the cleaner removes (echo
/// here; keyboard clatter and room noise in practice) must not push it to the top.
#[test]
fn the_level_meter_shows_the_cleaned_sound_not_the_raw_microphone() {
    fn meter(echo_cancellation: bool) -> f32 {
        let mut options = off();
        options.echo_cancellation = echo_cancellation;
        let (mut p, level, processing) = pipeline(options);
        processing.lock().unwrap().set_delay_ms(60);
        let mut state = 7u32;
        let mut history: Vec<f32> = Vec::new();
        let mut last = 0.0;
        for b in 0..1_200usize {
            let played: Vec<f32> = (0..BLOCK)
                .map(|_| {
                    state = state.wrapping_mul(1664525).wrapping_add(1013904223);
                    0.3 * ((state >> 8) as f32 / (1 << 23) as f32 - 1.0)
                })
                .collect();
            processing.lock().unwrap().played(&played);
            history.extend_from_slice(&played);
            let end = history.len();
            let mic: Vec<f32> = (0..BLOCK)
                .map(|i| {
                    (end - BLOCK + i)
                        .checked_sub(48 * 50)
                        .map_or(0.0, |j| history[j] * 0.5)
                })
                .collect();
            p.process(&mic);
            if b >= 1_100 {
                last = level.get();
            }
        }
        last
    }
    let raw = meter(false);
    let cleaned = meter(true);
    assert!(raw > 0.6, "the echo is loud without cleaning: {raw}");
    assert!(cleaned < raw - 0.15, "cleaned {cleaned}, raw {raw}");
}

/// The noise filter sits in the pipeline: a steady fan reads on the meter with it off, and not with it on.
#[test]
fn the_noise_filter_takes_a_fan_off_the_meter() {
    fn meter(filter: NoiseFilter) -> f32 {
        let (mut p, level, _) = pipeline(off());
        p.set_noise_filter(filter);
        let mut noise = 7u32;
        let (mut a, mut b) = (0.0f32, 0.0f32);
        for _ in 0..300 {
            let block: Vec<f32> = (0..BLOCK)
                .map(|_| {
                    noise = noise.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                    let white = (noise >> 8) as f32 / (1 << 23) as f32 - 1.0;
                    a += 0.08 * (white - a);
                    b += 0.08 * (a - b);
                    b * 0.5
                })
                .collect();
            p.process(&block);
        }
        level.get()
    }
    let off = meter(NoiseFilter::Off);
    let on = meter(NoiseFilter::Standard);
    assert!(off > 0.3, "the fan should show without the filter: {off}");
    assert!(on < off - 0.3, "and mostly vanish with it: {on} vs {off}");
}
