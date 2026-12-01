use super::*;

fn collecting() -> (Sink, Arc<Mutex<Vec<f32>>>) {
    let store = Arc::new(Mutex::new(Vec::new()));
    let s = store.clone();
    (
        Box::new(move |b: &[f32]| s.lock().unwrap().extend_from_slice(b)),
        store,
    )
}

fn rms(x: &[f32]) -> f32 {
    (x.iter().map(|s| s * s).sum::<f32>() / x.len().max(1) as f32).sqrt()
}

fn no_processing() -> ProcessingOptions {
    ProcessingOptions {
        echo_cancellation: false,
        noise_suppression: false,
        gain_control: false,
        high_pass: false,
    }
}

#[test]
fn microphone_samples_at_any_rate_arrive_as_whole_ten_ms_blocks() {
    let (sink, got) = collecting();
    let d = Duplex::new(no_processing(), sink);
    // 44.1 kHz stereo in awkward chunks.
    for _ in 0..50 {
        d.on_input(&vec![0.1; 2 * 441 + 6], 2, 44_100);
    }
    let n = got.lock().unwrap().len();
    assert!(n > 0 && n % BLOCK == 0, "{n}");
    // About 50 × 10 ms.
    assert!((n as i64 - 24_000).abs() < 2_000, "{n}");
}

#[test]
fn the_speakers_play_what_was_queued_and_silence_when_nothing_is() {
    let (sink, _) = collecting();
    let d = Duplex::new(no_processing(), sink);
    let mut out = vec![1.0f32; 2 * 960];
    d.on_output(&mut out, 2, 48_000);
    assert!(out.iter().all(|s| *s == 0.0), "nothing queued: silence");
    d.playout
        .lock()
        .unwrap()
        .push("amy", &vec![0.25; BLOCK * 6]);
    d.on_output(&mut out, 2, 48_000);
    assert!(
        out.iter().all(|s| (*s - 0.25).abs() < 1e-6),
        "both channels play it"
    );
}

#[test]
fn a_44_1k_output_gets_the_right_amount_of_audio() {
    let (sink, _) = collecting();
    let d = Duplex::new(no_processing(), sink);
    let mut total_nonzero = 0;
    for _ in 0..40 {
        // Fed a block at a time, as the network would: a stream holds at most 200 ms.
        d.playout.lock().unwrap().push("amy", &vec![0.2; BLOCK]);
        let mut out = vec![0.0f32; 441]; // 10 ms mono at 44.1k
        d.on_output(&mut out, 1, 44_100);
        total_nonzero += out.iter().filter(|s| **s > 0.1).count();
    }
    assert!(total_nonzero > 40 * 441 - 600, "{total_nonzero}");
}

/// The whole loop with no hardware: speakers → a room → the microphone → cleaned → the sink.
fn echo_through_the_loop(echo_cancellation: bool) -> f32 {
    let (sink, got) = collecting();
    let mut options = no_processing();
    options.echo_cancellation = echo_cancellation;
    let d = Duplex::new(options, sink);
    d.set_device_latency_ms(10, 40);
    let mut state = 11u32;
    let mut heard: Vec<f32> = Vec::new();
    for b in 0..1_500usize {
        let far: Vec<f32> = (0..BLOCK)
            .map(|i| {
                state = state.wrapping_mul(1664525).wrapping_add(1013904223);
                let noise = (state >> 8) as f32 / (1 << 23) as f32 - 1.0;
                if ((b * BLOCK + i) / 4_800) % 4 != 3 {
                    0.3 * noise
                } else {
                    0.0
                }
            })
            .collect();
        d.playout.lock().unwrap().push("far", &far);
        let mut speaker = vec![0.0f32; BLOCK];
        d.on_output(&mut speaker, 1, 48_000);
        heard.extend_from_slice(&speaker);
        let end = heard.len();
        let mic: Vec<f32> = (0..BLOCK)
            .map(|i| {
                (end - BLOCK + i)
                    .checked_sub(48 * 50)
                    .map_or(0.0, |j| heard[j] * 0.5)
            })
            .collect();
        d.on_input(&mic, 1, 48_000);
    }
    let out = got.lock().unwrap();
    rms(&out[out.len() - 48_000..])
}

#[test]
fn the_full_loop_cancels_the_speakers_out_of_the_microphone() {
    let with = echo_through_the_loop(true);
    let without = echo_through_the_loop(false);
    assert!(without > 0.03, "audible without cancellation: {without}");
    assert!(with < without * 0.25, "with {with}, without {without}");
}
