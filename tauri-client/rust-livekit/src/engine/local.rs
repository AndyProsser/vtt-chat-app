//! Sounds the app plays for itself (recording cues, the DM's soundboard monitor). When the mixer engine
//! is running they go *through its playout mixer* instead of a second sound-card stream, which is what
//! lets the echo canceller know about them. With no mixer running they play the old way.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use super::playout::Playout;
use crate::voice_fx::BLOCK;

static CURRENT: Mutex<Option<Arc<Mutex<Playout>>>> = Mutex::new(None);

/// Called by the mixer engine when it starts (with its playout) and stops (with `None`).
pub fn set(playout: Option<Arc<Mutex<Playout>>>) {
    *CURRENT.lock().unwrap_or_else(|e| e.into_inner()) = playout;
}

/// The running mixer's playout, if the mixer engine is in use.
pub fn current() -> Option<Arc<Mutex<Playout>>> {
    CURRENT.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

/// Plays `samples` (mono, 48 kHz) as stream `stream` in real time and returns when they have all been
/// handed over. Paced because a stream holds only 200 ms. `false` when the mixer is not running.
pub fn play_blocking(stream: &str, samples: &[f32]) -> bool {
    let Some(playout) = current() else {
        return false;
    };
    for chunk in samples.chunks(BLOCK) {
        let mut block = chunk.to_vec();
        block.resize(BLOCK, 0.0);
        playout
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .push(stream, &block);
        std::thread::sleep(Duration::from_millis(10));
    }
    // Let the last of it reach the speakers before the caller treats the sound as finished.
    std::thread::sleep(Duration::from_millis(80));
    true
}

#[cfg(test)]
#[path = "../../test/engine/local.rs"]
mod tests;
