use super::*;

#[test]
fn blocks_are_made_on_the_clock_and_a_stall_does_not_burst() {
    assert_eq!(due_blocks(Duration::ZERO, 0), 1);
    assert_eq!(due_blocks(Duration::from_millis(9), 1), 0);
    assert_eq!(due_blocks(Duration::from_millis(10), 1), 1);
    assert_eq!(due_blocks(Duration::from_millis(35), 1), 3);
    assert_eq!(due_blocks(Duration::from_secs(30), 0), 5, "capped catch-up");
}

#[test]
fn a_preview_is_added_without_clipping() {
    let mut block = [0.5, -0.9, 0.2];
    add_clamped(&mut block, &[0.25, -0.5, 0.0]);
    assert_eq!(block, [0.75, -1.0, 0.2]);
}

#[test]
fn a_preview_never_reaches_the_sink() {
    let seen = Arc::new(Mutex::new(0usize));
    let counter = Arc::clone(&seen);
    let engine = SoundEngine::spawn();
    engine.set_monitor(false);
    engine.set_sink(Some(Arc::new(move |_: &[f32]| {
        *counter.lock().unwrap() += 1
    })));
    // No output device is needed for this: the sound thread mixes either way; only the speakers would be silent.
    engine.preview_play(
        "p",
        Arc::new(vec![0.1; SAMPLE_RATE as usize / 10]),
        false,
        1.0,
    );
    std::thread::sleep(Duration::from_millis(250));
    assert_eq!(*seen.lock().unwrap(), 0, "the sink got preview blocks");
    engine.preview_stop(None);
}

#[test]
fn the_monitor_passes_48k_straight_through() {
    let mut ring = MonitorRing::default();
    ring.push_block(&[0.1, 0.2, 0.3, 0.4, 0.5]);
    let mut out = [0.0; 3];
    ring.pull(&mut out, 48_000);
    assert_eq!(out, [0.1, 0.2, 0.3]);
}

#[test]
fn the_monitor_resamples_to_the_device_rate() {
    let mut ring = MonitorRing::default();
    ring.push_block(&(0..4800).map(|i| i as f32 / 4800.0).collect::<Vec<_>>());
    let mut out = vec![0.0; 2205]; // 44.1 kHz for 0.05 s
    ring.pull(&mut out, 44_100);
    assert!(out.windows(2).all(|w| w[1] >= w[0]), "a ramp stays a ramp");
    assert!((out[2204] - 0.4999).abs() < 0.01, "{}", out[2204]);
    // 2205 output samples at 44.1 kHz consume 2400 input samples.
    assert!(
        (ring.len() as i64 - (4800 - 2400)).abs() <= 2,
        "{}",
        ring.len()
    );
}

#[test]
fn an_empty_monitor_plays_silence_and_a_stalled_one_stays_bounded() {
    let mut ring = MonitorRing::default();
    let mut out = [1.0; 4];
    ring.pull(&mut out, 48_000);
    assert_eq!(out, [0.0; 4]);
    for _ in 0..100 {
        ring.push_block(&[0.5; BLOCK]);
    }
    assert!(ring.len() <= MONITOR_MAX_SAMPLES);
    assert!(!ring.is_empty());
}

/// Plays half a second of tone through the whole path: `cargo test -p rust-livekit -- --ignored live_`.
/// The sink must receive 10 ms blocks on a steady clock; whether the speakers are audible is for a
/// person to judge.
#[test]
#[ignore = "needs an audio output device"]
fn live_tone_goes_to_the_sink_and_the_speakers() {
    let blocks = Arc::new(Mutex::new(0usize));
    let seen = Arc::clone(&blocks);
    let engine = SoundEngine::spawn();
    engine.set_sink(Some(Arc::new(move |b: &[f32]| {
        assert_eq!(b.len(), BLOCK);
        *seen.lock().unwrap() += 1;
    })));
    let tone: Vec<f32> = (0..SAMPLE_RATE / 2)
        .map(|i| (i as f32 * 440.0 * std::f32::consts::TAU / SAMPLE_RATE as f32).sin() * 0.2)
        .collect();
    engine.play("tone", Arc::new(tone), false, 1.0, false);
    std::thread::sleep(Duration::from_millis(900));
    let n = *blocks.lock().unwrap();
    assert!(
        (45..=55).contains(&n),
        "expected ~50 blocks of 10 ms, got {n}"
    );
    engine.stop_all();
}

/// The whole injection path against a real LiveKit server: a DM client publishes the soundboard
/// track and the engine feeds it a 440 Hz tone. Run `node scripts/dev/listen-soundboard.ts` first
/// (it waits for the track and reports what it heard), then:
/// `VTT_TEST_URL=ws://127.0.0.1:7880 VTT_TEST_TOKEN=<dm voice token> cargo test -p rust-livekit -- --ignored the_soundboard_track`
#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs a LiveKit server, a DM token and the listener script"]
async fn the_soundboard_track_reaches_other_participants() {
    let url = std::env::var("VTT_TEST_URL").expect("VTT_TEST_URL");
    let token = std::env::var("VTT_TEST_TOKEN").expect("VTT_TEST_TOKEN");
    let client = crate::LiveKitClient::connect(&url, &token, Arc::new(|_| {}), Arc::new(|_| {}))
        .await
        .expect("connect");
    let sink = client
        .voice_control()
        .sound_sink()
        .await
        .expect("publish the soundboard track");
    let engine = SoundEngine::spawn();
    engine.set_monitor(false);
    engine.set_sink(Some(sink));
    let tone: Vec<f32> = (0..SAMPLE_RATE * 6)
        .map(|i| (i as f32 * 440.0 * std::f32::consts::TAU / SAMPLE_RATE as f32).sin() * 0.4)
        .collect();
    // Give the listener time to subscribe, then play.
    tokio::time::sleep(Duration::from_secs(4)).await;
    engine.play("tone", Arc::new(tone), false, 1.0, false);
    tokio::time::sleep(Duration::from_secs(8)).await;
    engine.stop_all();
    client.disconnect().await.ok();
}
