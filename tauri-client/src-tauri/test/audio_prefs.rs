use super::*;

#[test]
fn an_old_file_without_the_new_fields_still_loads() {
    let prefs: AudioPrefs = serde_json::from_str(r#"{"input":"mic","output":null}"#).unwrap();
    assert_eq!(prefs.input.as_deref(), Some("mic"));
    assert!(prefs.uses_mixer(), "the app's own engine is the default");
    assert!(prefs.volumes.is_empty());
    assert!(
        prefs.auto_gain_on(),
        "automatic volume is on unless switched off"
    );
    assert!(
        !prefs.headphones_on(),
        "echo cancelling stays on unless the player says headphones"
    );
}

#[test]
fn the_platform_layer_is_used_only_when_asked_for() {
    use rust_livekit::AudioBackend::{Mixer, Platform};
    let chosen = |engine: &str| AudioPrefs {
        engine: Some(engine.into()),
        ..Default::default()
    };
    assert_eq!(AudioPrefs::default().backend(None), Mixer);
    assert_eq!(chosen("mixer").backend(None), Mixer);
    assert_eq!(chosen("platform").backend(None), Platform);
    assert_eq!(AudioPrefs::default().backend(Some("platform")), Platform);
    assert_eq!(AudioPrefs::default().backend(Some("mixer")), Mixer);
}

#[test]
fn the_voice_preset_is_natural_until_chosen_and_a_bad_name_falls_back() {
    use rust_livekit::engine::voice_tone::VoicePreset;
    assert_eq!(
        AudioPrefs::default().voice_preset_level(),
        VoicePreset::from_name("natural").unwrap()
    );
    let chosen = AudioPrefs {
        voice_preset: Some("broadcast".into()),
        ..Default::default()
    };
    assert_eq!(
        chosen.voice_preset_level(),
        VoicePreset::from_name("broadcast").unwrap()
    );
    let bad = AudioPrefs {
        voice_preset: Some("loud".into()),
        ..Default::default()
    };
    assert_eq!(
        bad.voice_preset_level(),
        VoicePreset::from_name("natural").unwrap()
    );
}

#[test]
fn engine_gain_and_volumes_round_trip() {
    let mut prefs = AudioPrefs {
        engine: Some("mixer".into()),
        mic_gain: Some(1.5),
        auto_gain: Some(false),
        headphones: Some(true),
        noise_filter: Some("strong".into()),
        voice_preset: Some("warm".into()),
        ..Default::default()
    };
    prefs.volumes.insert("user-1".into(), 0.5);
    let back: AudioPrefs = serde_json::from_str(&serde_json::to_string(&prefs).unwrap()).unwrap();
    assert_eq!(back, prefs);
    assert!(back.uses_mixer());
    assert!(!back.auto_gain_on());
    assert!(back.headphones_on());
    assert_eq!(
        back.noise_filter_level(),
        rust_livekit::engine::denoise::NoiseFilter::Strong
    );
}

#[test]
fn choices_survive_a_restart_and_a_missing_file_means_defaults() {
    let dir = std::env::temp_dir().join(format!("vtt-audio-prefs-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    assert_eq!(AudioPrefs::load(&dir), AudioPrefs::default());
    let prefs = AudioPrefs::default()
        .with("input", Some("mic-1".into()))
        .unwrap()
        .with("output", Some("spk-2".into()))
        .unwrap();
    prefs.save(&dir).unwrap();
    assert_eq!(AudioPrefs::load(&dir), prefs);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn only_input_and_output_can_be_set_and_none_clears_a_choice() {
    let prefs = AudioPrefs {
        input: Some("a".into()),
        output: None,
        ..Default::default()
    };
    assert_eq!(prefs.clone().with("input", None).unwrap().input, None);
    assert!(prefs.with("camera", Some("x".into())).is_err());
}
