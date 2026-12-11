use super::*;

fn sine(amp: f32, hz: f32, samples: usize) -> Vec<f32> {
    (0..samples)
        .map(|i| amp * (2.0 * std::f32::consts::PI * hz * i as f32 / 48_000.0).sin())
        .collect()
}

fn rms(x: &[f32]) -> f32 {
    (x.iter().map(|s| s * s).sum::<f32>() / x.len().max(1) as f32).sqrt()
}

#[test]
fn rendering_off_returns_the_clip_unchanged_apart_from_padding() {
    let clip = sine(0.2, 300.0, BLOCK * 3 + 100);
    let out = render(&clip, VoicePreset::OFF);
    assert_eq!(out.len(), BLOCK * 4);
    assert_eq!(&out[..clip.len()], &clip[..]);
    assert!(out[clip.len()..].iter().all(|s| *s == 0.0));
}

#[test]
fn the_same_clip_sounds_different_under_each_preset() {
    // A body-range tone, quiet enough for the equaliser alone: Warm adds more low end than Natural.
    let clip = sine(0.01, 120.0, BLOCK * 60);
    let natural = rms(&render(&clip, VoicePreset::from_name("natural").unwrap())[BLOCK * 30..]);
    let warm = rms(&render(&clip, VoicePreset::from_name("warm").unwrap())[BLOCK * 30..]);
    let off = rms(&render(&clip, VoicePreset::OFF)[BLOCK * 30..]);
    assert!(warm > natural && natural > off);
}

#[test]
fn an_empty_clip_renders_to_nothing() {
    assert!(render(&[], VoicePreset::from_name("broadcast").unwrap()).is_empty());
}

#[test]
fn a_fresh_test_is_idle_and_cannot_play() {
    let test = VoiceTest::default();
    assert_eq!(test.status().phase, Phase::Idle);
    assert!(test
        .play(VoicePreset::from_name("natural").unwrap(), None)
        .is_err());
}

#[test]
fn the_length_is_kept_between_three_and_ten_seconds() {
    assert_eq!(clamp_seconds(1), 3);
    assert_eq!(clamp_seconds(7), 7);
    assert_eq!(clamp_seconds(60), 10);
}

#[test]
fn clearing_forgets_a_held_clip() {
    let test = VoiceTest::default();
    {
        let mut inner = test.inner.lock().unwrap();
        inner.clip = vec![0.1; BLOCK];
        inner.phase = Phase::Ready;
        inner.total_ms = 10;
    }
    assert_eq!(test.status().phase, Phase::Ready);
    test.clear();
    assert_eq!(test.status().phase, Phase::Idle);
    assert_eq!(test.status().total_ms, 0);
}

/// Needs a microphone and speakers: `cargo test -p rust-livekit -- --ignored voice_test_records`.
#[test]
#[ignore = "needs a microphone and speakers"]
fn voice_test_records_and_plays_back() {
    let test = VoiceTest::default();
    test.record(
        3,
        TestSettings {
            input: None,
            output: None,
            mic_gain: 1.0,
            auto_gain: true,
            headphones: false,
            noise_filter: NoiseFilter::Standard,
        },
    )
    .expect("starts");
    while test.status().phase == Phase::Recording {
        std::thread::sleep(Duration::from_millis(50));
    }
    assert_eq!(test.status().phase, Phase::Ready);
    test.play(VoicePreset::from_name("natural").unwrap(), None)
        .expect("plays");
    while test.status().phase == Phase::Playing {
        std::thread::sleep(Duration::from_millis(50));
    }
    assert_eq!(test.status().phase, Phase::Ready);
}
