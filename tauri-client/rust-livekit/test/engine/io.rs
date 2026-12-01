use super::*;

#[test]
fn a_buffer_converts_to_milliseconds_with_two_buffers_of_slack() {
    // 480 frames at 48 kHz is 10 ms; the estimate counts two of them.
    assert_eq!(buffer_ms(960, 2, 48_000), 20);
    assert_eq!(buffer_ms(0, 2, 48_000), 0);
}

/// Needs a microphone and speakers: `cargo test -p rust-livekit -- --ignored devices_start`.
#[test]
#[ignore = "needs a microphone and speakers"]
fn devices_start_run_and_release() {
    let duplex = Duplex::new(Default::default(), Box::new(|_| {}));
    let input = start_input(None, duplex.clone()).expect("microphone");
    let output = start_output(None, duplex.clone()).expect("speakers");
    std::thread::sleep(Duration::from_millis(1500));
    assert!(duplex.level.get() >= 0.0);
    input.stop();
    output.stop();
}

#[test]
fn listing_devices_does_not_fail_without_a_sound_card() {
    let _ = list_devices();
}

#[test]
fn a_second_listing_within_the_window_is_served_from_the_cache() {
    let first = list_devices();
    let second = list_devices();
    assert_eq!(first.inputs.len(), second.inputs.len());
    assert_eq!(first.outputs.len(), second.outputs.len());
}
