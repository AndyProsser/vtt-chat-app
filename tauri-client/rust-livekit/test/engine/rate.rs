use super::*;

fn sine(len: usize, hz: f32, rate: f32) -> Vec<f32> {
    (0..len)
        .map(|i| (2.0 * std::f32::consts::PI * hz * i as f32 / rate).sin())
        .collect()
}

#[test]
fn equal_rates_pass_straight_through() {
    let mut r = Rate::new(48_000, 48_000);
    let mut out = Vec::new();
    r.process(&[0.1, 0.2], &mut out);
    assert_eq!(out, vec![0.1, 0.2]);
}

#[test]
fn the_output_length_follows_the_ratio_over_many_irregular_chunks() {
    let mut r = Rate::new(44_100, 48_000);
    let input = sine(44_100, 440.0, 44_100.0);
    let mut out = Vec::new();
    for chunk in input.chunks(441 + 7) {
        r.process(chunk, &mut out);
    }
    // Primed with its look-ahead, so nothing is held back.
    assert!((out.len() as i64 - 48_000).abs() <= 3, "{}", out.len());
}

#[test]
fn chunk_boundaries_make_no_difference() {
    let input = sine(8_820, 300.0, 44_100.0);
    let mut whole = Vec::new();
    Rate::new(44_100, 48_000).process(&input, &mut whole);
    let mut pieces = Vec::new();
    let mut r = Rate::new(44_100, 48_000);
    for chunk in input.chunks(333) {
        r.process(chunk, &mut pieces);
    }
    let n = whole.len().min(pieces.len());
    assert!(n > 9_000);
    assert!(whole[..n]
        .iter()
        .zip(&pieces[..n])
        .all(|(a, b)| (a - b).abs() < 1e-5));
}

#[test]
fn a_tone_keeps_its_frequency_going_down_and_up() {
    // 441 Hz at 44.1k is exactly 100 samples a cycle; at 48k it is 108.8 samples a cycle.
    let mut out = Vec::new();
    Rate::new(44_100, 48_000).process(&sine(44_100, 441.0, 44_100.0), &mut out);
    // The first few samples are the filter's lead-in (near-zero values whose sign means nothing): skip them.
    let crossings = out[50..]
        .windows(2)
        .filter(|w| w[0] <= 0.0 && w[1] > 0.0)
        .count();
    assert!((crossings as i64 - 441).abs() <= 2, "{crossings}");
    let mut down = Vec::new();
    Rate::new(48_000, 16_000).process(&sine(48_000, 441.0, 48_000.0), &mut down);
    let crossings = down[50..]
        .windows(2)
        .filter(|w| w[0] <= 0.0 && w[1] > 0.0)
        .count();
    assert!((crossings as i64 - 441).abs() <= 2, "{crossings}");
}

fn rms(samples: &[f32]) -> f32 {
    (samples.iter().map(|s| s * s).sum::<f32>() / samples.len() as f32).sqrt()
}

#[test]
fn the_top_of_the_voice_keeps_its_level_going_up() {
    // Linear interpolation lost 1.5 dB at 10 kHz and 3 dB at 15 kHz; the sinc filter keeps it flat to 17 kHz.
    for hz in [1_000.0, 10_000.0, 15_000.0, 17_000.0] {
        let mut out = Vec::new();
        Rate::new(44_100, 48_000).process(&sine(44_100, hz, 44_100.0), &mut out);
        let steady = &out[1_000..out.len() - 1_000];
        let level = rms(steady) * std::f32::consts::SQRT_2;
        assert!((level - 1.0).abs() < 0.01, "{hz} Hz came out at {level}");
    }
}

#[test]
fn going_down_removes_what_the_new_rate_cannot_carry() {
    // 10 kHz is above 16 kHz's Nyquist (8 kHz): linear interpolation folded it back in as a 6 kHz tone.
    let mut out = Vec::new();
    Rate::new(48_000, 16_000).process(&sine(48_000, 10_000.0, 48_000.0), &mut out);
    let steady = &out[500..out.len() - 500];
    assert!(rms(steady) < 0.001, "alias left at {}", rms(steady));
}

#[test]
fn a_steady_level_passes_exactly() {
    let mut out = Vec::new();
    Rate::new(44_100, 48_000).process(&[0.5; 4_410], &mut out);
    assert!(out[100..].iter().all(|s| (s - 0.5).abs() < 1e-4));
}

#[test]
fn each_block_comes_out_whole_from_the_first() {
    // The speakers ask for one block at a time; a resampler that held back look-ahead would come back short on
    // the first one and make them ask for an extra block the mixer may not have yet.
    let mut r = Rate::new(48_000, 44_100);
    for _ in 0..10 {
        let mut out = Vec::new();
        r.process(&[0.2; 480], &mut out);
        assert!((440..=442).contains(&out.len()), "{}", out.len());
    }
}

#[test]
fn the_delay_is_fixed_and_small() {
    // A tone resampled up lines up with the same tone made at the new rate, shifted by the filter's delay.
    let mut r = Rate::new(44_100, 48_000);
    let delay_out = r.half as f64 * 48_000.0 / 44_100.0;
    assert!(delay_out < 25.0, "{delay_out}");
    let mut out = Vec::new();
    r.process(&sine(44_100, 441.0, 44_100.0), &mut out);
    let worst = (1_000..40_000)
        .map(|i| {
            let t = (i as f64 - delay_out) / 48_000.0;
            let want = (2.0 * std::f64::consts::PI * 441.0 * t).sin() as f32;
            (out[i] - want).abs()
        })
        .fold(0.0f32, f32::max);
    assert!(worst < 0.01, "{worst}");
}
