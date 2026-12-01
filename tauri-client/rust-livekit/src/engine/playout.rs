//! The playback mixer: every voice and local sound is a named stream of 48 kHz mono samples with its own
//! volume. The sound card asks for one 10 ms block at a time and gets the sum, kept below full scale.
//! Pure arithmetic with no device, so it is fully unit-tested.

use std::collections::{HashMap, VecDeque};

use crate::voice_fx::BLOCK;

/// A stream waits for this much audio before it starts, so a trickle does not play as a stutter.
const PREROLL: usize = BLOCK * 2;
/// The most a stream may hold (200 ms). Beyond it the oldest audio is dropped, so a stalled output
/// device can never make memory or delay grow without bound.
const MAX_BUFFERED: usize = BLOCK * 20;
/// The loudest everything together may be turned up.
pub const MAX_GAIN: f32 = 2.0;
/// The loudest one person may be turned up (4x, +12 dB): a very quiet microphone needs it. The soft limiter on
/// the sum keeps a boosted voice from clipping.
pub const MAX_PLAYER_GAIN: f32 = 4.0;

struct Stream {
    buffered: VecDeque<f32>,
    gain: f32,
    /// The loudest sample ever pushed: lets a test (or a "who is talking" hint) see that audio arrived.
    peak: f32,
    /// False until `PREROLL` has arrived, and again after the stream runs dry.
    playing: bool,
}

pub struct Playout {
    streams: HashMap<String, Stream>,
    master: f32,
}

impl Default for Playout {
    fn default() -> Self {
        Self::new()
    }
}

impl Playout {
    pub fn new() -> Self {
        Self {
            streams: HashMap::new(),
            master: 1.0,
        }
    }

    /// Adds samples to `stream`, creating it (at full volume) the first time.
    pub fn push(&mut self, stream: &str, samples: &[f32]) {
        let s = self.streams.entry(stream.to_string()).or_insert(Stream {
            buffered: VecDeque::new(),
            gain: 1.0,
            peak: 0.0,
            playing: false,
        });
        s.peak = samples.iter().fold(s.peak, |m, x| m.max(x.abs()));
        s.buffered.extend(samples.iter().copied());
        if s.buffered.len() > MAX_BUFFERED {
            let excess = s.buffered.len() - MAX_BUFFERED;
            s.buffered.drain(..excess);
        }
        if s.buffered.len() >= PREROLL {
            s.playing = true;
        }
    }

    /// One stream's volume: 0 silent, 1 as received, up to [`MAX_PLAYER_GAIN`]. Remembered even before the
    /// stream has any audio, so a saved volume applies the moment that person starts talking.
    pub fn set_gain(&mut self, stream: &str, gain: f32) {
        let gain = gain.clamp(0.0, MAX_PLAYER_GAIN);
        self.streams
            .entry(stream.to_string())
            .or_insert(Stream {
                buffered: VecDeque::new(),
                gain,
                peak: 0.0,
                playing: false,
            })
            .gain = gain;
    }

    pub fn gain(&self, stream: &str) -> f32 {
        self.streams.get(stream).map_or(1.0, |s| s.gain)
    }

    /// The loudest sample this stream has delivered so far (0 if it never has).
    pub fn peak_seen(&self, stream: &str) -> f32 {
        self.streams.get(stream).map_or(0.0, |s| s.peak)
    }

    /// Everything's volume together.
    pub fn set_master(&mut self, master: f32) {
        self.master = master.clamp(0.0, MAX_GAIN);
    }

    /// Forgets a stream and its audio (someone left). Its volume is forgotten too.
    pub fn remove(&mut self, stream: &str) {
        self.streams.remove(stream);
    }

    /// Drops buffered audio but keeps volumes (a sound stopped, or the call was rejoined).
    pub fn clear_audio(&mut self, stream: &str) {
        if let Some(s) = self.streams.get_mut(stream) {
            s.buffered.clear();
            s.playing = false;
        }
    }

    /// The next 10 ms for the speakers.
    pub fn next_block(&mut self) -> [f32; BLOCK] {
        let mut out = [0.0f32; BLOCK];
        for s in self.streams.values_mut() {
            if !s.playing {
                continue;
            }
            for slot in out.iter_mut() {
                match s.buffered.pop_front() {
                    Some(x) => *slot += x * s.gain,
                    None => {
                        // Ran dry: wait for a fresh pre-roll rather than play the trickle.
                        s.playing = false;
                        break;
                    }
                }
            }
        }
        for slot in out.iter_mut() {
            *slot = soft_limit(*slot * self.master);
        }
        out
    }

    pub fn stream_count(&self) -> usize {
        self.streams.len()
    }
}

/// Linear up to 0.8, then a smooth curve that approaches full scale and never passes it.
fn soft_limit(x: f32) -> f32 {
    const KNEE: f32 = 0.8;
    let a = x.abs();
    if a <= KNEE {
        x
    } else {
        x.signum() * (KNEE + (1.0 - KNEE) * ((a - KNEE) / (1.0 - KNEE)).tanh())
    }
}

#[cfg(test)]
#[path = "../../test/engine/playout.rs"]
mod tests;
