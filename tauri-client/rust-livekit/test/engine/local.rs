use super::*;
use std::sync::Mutex as StdMutex;

// The registry is process-wide, so tests that touch it must not run at the same time.
static SERIAL: StdMutex<()> = StdMutex::new(());

#[test]
fn without_a_mixer_nothing_is_played_here() {
    let _guard = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
    set(None);
    assert!(!play_blocking("local:cue", &[0.1; 480]));
}

#[test]
fn with_a_mixer_the_sound_reaches_its_playout_in_order_and_in_time() {
    let _guard = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
    let playout = Arc::new(Mutex::new(Playout::new()));
    set(Some(playout.clone()));
    let started = std::time::Instant::now();
    let drained = Arc::clone(&playout);
    // Drain as a sound card would, so the 200 ms cap is not what limits the test.
    let drain = std::thread::spawn(move || {
        let mut peak = 0.0f32;
        for _ in 0..60 {
            let block = drained.lock().unwrap().next_block();
            peak = block.iter().fold(peak, |m, s| m.max(s.abs()));
            std::thread::sleep(Duration::from_millis(10));
        }
        peak
    });
    assert!(play_blocking("local:cue", &vec![0.4; BLOCK * 20]));
    assert!(
        started.elapsed() >= Duration::from_millis(200),
        "paced, not dumped"
    );
    assert!(drain.join().unwrap() > 0.3);
    assert!(playout.lock().unwrap().peak_seen("local:cue") > 0.3);
    set(None);
}
