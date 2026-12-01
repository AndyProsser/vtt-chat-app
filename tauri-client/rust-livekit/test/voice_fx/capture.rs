use super::*;

#[test]
fn stereo_is_averaged_to_mono_and_48k_passes_through() {
    assert_eq!(
        to_mono_48k(&[1.0, 0.0, 0.5, 0.5], 2, 48_000),
        vec![0.5, 0.5]
    );
    assert_eq!(
        to_mono_48k(&[0.1, 0.2, 0.3], 1, 48_000),
        vec![0.1, 0.2, 0.3]
    );
}

#[test]
fn a_44_1k_input_is_resampled_to_the_right_length_and_keeps_its_shape() {
    let input: Vec<f32> = (0..4410).map(|i| i as f32 / 4410.0).collect(); // a ramp, 0.1 s
    let out = to_mono_48k(&input, 1, 44_100);
    assert!((out.len() as i64 - 4800).abs() <= 2, "{}", out.len());
    assert!(out.windows(2).all(|w| w[1] >= w[0]), "a ramp stays a ramp");
    assert!((out[out.len() - 1] - 1.0).abs() < 0.01);
}

#[test]
fn nothing_in_nothing_out() {
    assert!(to_mono_48k(&[], 2, 44_100).is_empty());
}

#[test]
fn blocker_releases_only_whole_ten_millisecond_blocks_in_order() {
    let mut b = Blocker::default();
    b.push(&vec![0.5; 300]);
    assert!(b.next_block().is_none());
    b.push(&vec![0.25; 700]);
    let first = b.next_block().unwrap();
    assert_eq!(first.len(), BLOCK);
    assert_eq!(first[0], 0.5);
    assert_eq!(first[479], 0.25);
    assert!(b.next_block().is_some(), "1000 samples hold two blocks");
    assert!(b.next_block().is_none());
}

#[test]
fn conversion_to_i16_clamps_and_scales() {
    assert_eq!(
        to_i16(&[0.0, 1.0, -1.0, 2.0, -3.0]),
        vec![0, 32767, -32767, 32767, -32767]
    );
}

/// Needs a real microphone: `cargo test -p rust-livekit -- --ignored microphone`.
#[test]
#[ignore = "needs a microphone"]
fn the_default_microphone_starts_runs_and_releases() {
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .unwrap();
    let source = NativeAudioSource::new(
        livekit::webrtc::audio_source::AudioSourceOptions::default(),
        SAMPLE_RATE,
        1,
        100,
    );
    let capture = FxCapture::start(
        source,
        Voice::from_name("giant").unwrap(),
        runtime.handle().clone(),
    )
    .expect("the microphone should start");
    std::thread::sleep(Duration::from_millis(1500));
    capture.stop();
}
