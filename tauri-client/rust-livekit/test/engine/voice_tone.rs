use super::*;

fn sine(amp: f32, hz: f32, blocks: usize) -> Vec<f32> {
    (0..BLOCK * blocks)
        .map(|i| amp * (2.0 * PI * hz * i as f32 / SAMPLE_RATE as f32).sin())
        .collect()
}

fn run(tone: &mut VoiceTone, input: &[f32]) -> Vec<f32> {
    input.chunks(BLOCK).flat_map(|b| tone.process(b)).collect()
}

/// RMS over the last half, after the filters and the compressor have settled.
fn settled_rms(x: &[f32]) -> f32 {
    let tail = &x[x.len() / 2..];
    (tail.iter().map(|s| s * s).sum::<f32>() / tail.len() as f32).sqrt()
}

fn db(ratio: f32) -> f32 {
    20.0 * ratio.log10()
}

#[test]
fn off_passes_the_voice_through_untouched() {
    let mut tone = VoiceTone::new(VoicePreset::OFF);
    let input = sine(0.3, 440.0, 4);
    assert_eq!(run(&mut tone, &input), input);
}

fn gain_at(preset: VoicePreset, hz: f32) -> f32 {
    // A quiet tone sits below the compressor's range, so only the equaliser acts.
    let mut tone = VoiceTone::new(preset);
    let input = sine(0.01, hz, 50);
    db(settled_rms(&run(&mut tone, &input)) / settled_rms(&input))
}

#[test]
fn natural_adds_body_and_gives_back_a_little_air() {
    assert!(gain_at(VoicePreset::from_name("natural").unwrap(), 100.0) >= 1.5);
    assert!(gain_at(VoicePreset::from_name("natural").unwrap(), 250.0) >= 2.0);
    // The noise filter takes 2 to 6 dB off the top of a voice (examples/voice_spectrum.rs, 2026-12-11);
    // Natural gives some of it back, gently, without becoming brighter than it is deep.
    let air = gain_at(VoicePreset::from_name("natural").unwrap(), 12_000.0);
    assert!((0.5..=2.5).contains(&air), "{air:.1} dB at 12 kHz");
}

#[test]
fn every_preset_is_deeper_than_it_is_bright() {
    for preset in [
        VoicePreset::from_name("natural").unwrap(),
        VoicePreset::from_name("warm").unwrap(),
        VoicePreset::from_name("broadcast").unwrap(),
    ] {
        let body = gain_at(preset, 200.0);
        assert!(body >= 2.0, "{preset:?} adds only {body:.1} dB at 200 Hz");
        assert!(
            body > gain_at(preset, 3_500.0),
            "{preset:?} is brighter than it is deep"
        );
    }
}

#[test]
fn warm_has_more_low_end_than_natural_and_broadcast_has_more_air() {
    assert!(
        gain_at(VoicePreset::from_name("warm").unwrap(), 100.0)
            > gain_at(VoicePreset::from_name("natural").unwrap(), 100.0)
    );
    assert!(
        gain_at(VoicePreset::from_name("broadcast").unwrap(), 12_000.0)
            > gain_at(VoicePreset::from_name("natural").unwrap(), 12_000.0)
    );
    assert!(
        gain_at(VoicePreset::from_name("warm").unwrap(), 12_000.0)
            < gain_at(VoicePreset::from_name("natural").unwrap(), 12_000.0)
    );
}

#[test]
fn the_quiet_between_words_is_not_lifted() {
    // A tone 50 dB down stands for the room's tail. The compressor's make-up gain must not reach it, so
    // what the preset does to it is only what its equaliser does (no more than a dB or two at 1 kHz).
    for preset in [
        VoicePreset::from_name("natural").unwrap(),
        VoicePreset::from_name("warm").unwrap(),
        VoicePreset::from_name("broadcast").unwrap(),
    ] {
        let mut tone = VoiceTone::new(preset);
        let input = sine(0.003, 1_000.0, 80);
        let gain = db(settled_rms(&run(&mut tone, &input)) / settled_rms(&input));
        assert!(gain < 1.5, "{preset:?} lifted the room by {gain:.1} dB");
    }
}

#[test]
fn loud_and_quiet_speech_end_up_closer_together() {
    let spread = |preset| {
        let mut tone = VoiceTone::new(preset);
        let loud = settled_rms(&run(&mut tone, &sine(0.5, 1_000.0, 80)));
        let mut tone = VoiceTone::new(preset);
        let quiet = settled_rms(&run(&mut tone, &sine(0.05, 1_000.0, 80)));
        db(loud / quiet)
    };
    // 20 dB apart going in.
    assert!(spread(VoicePreset::from_name("broadcast").unwrap()) < 17.0);
    assert!(spread(VoicePreset::OFF) > 19.9);
}

#[test]
fn silence_stays_silent() {
    let mut tone = VoiceTone::new(VoicePreset::from_name("broadcast").unwrap());
    let out = run(&mut tone, &vec![0.0; BLOCK * 10]);
    assert!(out.iter().all(|s| s.abs() < 1e-6));
}

#[test]
fn a_loud_voice_never_clips() {
    for preset in [
        VoicePreset::from_name("natural").unwrap(),
        VoicePreset::from_name("warm").unwrap(),
        VoicePreset::from_name("broadcast").unwrap(),
    ] {
        let mut tone = VoiceTone::new(preset);
        for hz in [100.0, 1_000.0, 4_000.0] {
            let out = run(&mut tone, &sine(1.0, hz, 40));
            assert!(
                out.iter().all(|s| s.abs() <= 1.0),
                "{preset:?} clipped at {hz} Hz"
            );
        }
    }
}

#[test]
fn switching_preset_takes_effect_and_names_round_trip() {
    let mut tone = VoiceTone::new(VoicePreset::OFF);
    tone.set_preset(VoicePreset::from_name("warm").unwrap());
    assert_eq!(tone.preset(), VoicePreset::from_name("warm").unwrap());
    for preset in [
        VoicePreset::OFF,
        VoicePreset::from_name("natural").unwrap(),
        VoicePreset::from_name("warm").unwrap(),
        VoicePreset::from_name("broadcast").unwrap(),
    ] {
        assert_eq!(VoicePreset::from_name(preset.name()), Some(preset));
    }
    assert_eq!(VoicePreset::from_name("louder"), None);
}
