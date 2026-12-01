use super::super::pitch::tests::{estimate_freq, sine};
use super::*;
use crate::catalog::{catalog, Stage};

/// The robot's ring-modulator frequency, as the catalogue has it.
fn robot_hz() -> f32 {
    let robot = catalog().characters.iter().find(|c| c.name == "robot");
    robot
        .and_then(|c| {
            c.stages.iter().find_map(|s| match *s {
                Stage::Ring { hz, .. } => Some(hz),
                _ => None,
            })
        })
        .expect("the robot has a ring stage")
}

fn run(voice: Voice, input: &[f32]) -> Vec<f32> {
    let mut fx = VoiceFx::new(voice);
    let mut out = vec![0.0; input.len()];
    for (i, o) in input.chunks(480).zip(out.chunks_mut(480)) {
        fx.process(i, o);
    }
    out
}

/// Signal strength at `freq` (Goertzel), normalised to a unit-amplitude sine = 1.0.
fn strength(samples: &[f32], freq: f32) -> f32 {
    let w = 2.0 * PI * freq / SAMPLE_RATE as f32;
    let (mut s1, mut s2) = (0.0f32, 0.0f32);
    for x in samples {
        let s0 = x + 2.0 * w.cos() * s1 - s2;
        s2 = s1;
        s1 = s0;
    }
    let power = s1 * s1 + s2 * s2 - 2.0 * w.cos() * s1 * s2;
    2.0 * power.sqrt() / samples.len() as f32
}

#[test]
fn voices_have_names_that_round_trip_and_unknown_names_are_none() {
    for v in Voice::all() {
        assert_eq!(Voice::from_name(v.name()), Some(v));
    }
    assert_eq!(
        Voice::from_name(" Giant "),
        Some(Voice::from_name("giant").unwrap())
    );
    assert_eq!(Voice::from_name("chipmunk"), None);
}

#[test]
fn normal_is_untouched_and_adds_no_latency() {
    let input = sine(300.0, 0.2, 0.5);
    assert_eq!(run(Voice::NORMAL, &input), input);
    assert_eq!(VoiceFx::new(Voice::NORMAL).latency_ms(), 0.0);
}

#[test]
fn giant_is_lower_and_imp_is_higher_than_the_speaker() {
    let input = sine(300.0, 1.0, 0.5);
    let giant = estimate_freq(&run(Voice::from_name("giant").unwrap(), &input));
    let imp = estimate_freq(&run(Voice::from_name("imp").unwrap(), &input));
    assert!((giant - 216.0).abs() < 15.0, "giant {giant}");
    assert!((imp - 420.0).abs() < 25.0, "imp {imp}");
}

#[test]
fn robot_moves_the_energy_to_sidebands_around_the_voice() {
    let out = run(Voice::from_name("robot").unwrap(), &sine(440.0, 1.0, 0.5));
    let steady = &out[out.len() / 2..];
    let carrier = strength(steady, 440.0);
    let low = strength(steady, 440.0 - robot_hz());
    let high = strength(steady, 440.0 + robot_hz());
    assert!(low > 0.1 && high > 0.1, "sidebands {low} {high}");
    assert!(
        carrier < 0.2,
        "the plain voice should be mostly gone: {carrier}"
    );
}

#[test]
fn demon_is_deep_loud_and_never_clips() {
    let input = sine(200.0, 1.0, 0.9);
    let out = run(Voice::from_name("demon").unwrap(), &input);
    assert!(out.iter().all(|s| s.abs() <= 1.0));
    assert!((estimate_freq(&out) - 120.0).abs() < 12.0);
    assert!(
        out.iter().cloned().fold(0.0f32, f32::max) > 0.3,
        "not silent"
    );
}

fn peak(x: &[f32]) -> f32 {
    x.iter().fold(0.0f32, |m, s| m.max(s.abs()))
}

#[test]
fn dragon_is_deeper_than_the_demon_and_stays_in_range() {
    let input = sine(200.0, 1.5, 0.8);
    let out = run(Voice::from_name("dragon").unwrap(), &input);
    assert!(peak(&out) <= 1.0);
    assert!(peak(&out) > 0.2, "not silent");
    let dragon = estimate_freq(&out[out.len() / 3..]);
    assert!((dragon - 100.0).abs() < 15.0, "dragon {dragon}");
}

#[test]
fn god_layers_a_lowered_voice_over_a_much_lower_one() {
    let out = run(Voice::from_name("god").unwrap(), &sine(300.0, 1.5, 0.5));
    let steady = &out[out.len() / 2..];
    assert!(strength(steady, 240.0) > 0.08, "main voice missing");
    // The octave-down voice lands a little above 150 Hz (the shifter is not exact at this ratio).
    let sub = (145..=175)
        .step_by(5)
        .map(|f| strength(steady, f as f32))
        .fold(0.0f32, f32::max);
    assert!(sub > 0.05, "sub voice missing: {sub}");
    assert!(peak(&out) <= 1.0);
}

#[test]
fn drunk_wobbles_in_pitch_but_stays_near_the_speaker() {
    let input = sine(300.0, 3.0, 0.5);
    let out = run(Voice::from_name("drunk").unwrap(), &input);
    let slice = |i: usize| estimate_freq(&out[i * 4_800 + 24_000..(i + 1) * 4_800 + 24_000]);
    let freqs: Vec<f32> = (0..10).map(slice).collect();
    let (lo, hi) = freqs
        .iter()
        .fold((f32::MAX, f32::MIN), |(l, h), f| (l.min(*f), h.max(*f)));
    assert!(hi - lo > 6.0, "pitch should drift: {lo}..{hi}");
    assert!(lo > 255.0 && hi < 345.0, "but stay near 300 Hz: {lo}..{hi}");
}

#[test]
fn authoritative_is_a_little_lower_and_never_clips() {
    let out = run(
        Voice::from_name("authoritative").unwrap(),
        &sine(300.0, 1.0, 0.9),
    );
    assert!(peak(&out) <= 1.0);
    let f = estimate_freq(&out[out.len() / 3..]);
    assert!((f - 270.0).abs() < 15.0, "authoritative {f}");
}

#[test]
fn every_voice_keeps_silence_silent_and_reports_a_sane_latency() {
    for v in Voice::all() {
        assert!(run(v, &vec![0.0; 4_800]).iter().all(|s| *s == 0.0), "{v:?}");
        assert!(
            VoiceFx::new(v).latency_ms() < 50.0,
            "{v:?} adds too much delay"
        );
    }
}
