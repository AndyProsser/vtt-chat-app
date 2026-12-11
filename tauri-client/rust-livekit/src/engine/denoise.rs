//! Background-noise removal for the microphone: RNNoise, in its pure-Rust form (`nnnoiseless`), run on the
//! app's own 10 ms blocks. RNNoise is a small neural network trained on speech and noise; it removes steady
//! sounds (fans, air conditioning, hum) and many short ones (keyboard and mouse clicks) while keeping the
//! voice. It runs after WebRTC's echo cancellation and before the character voice, so it never sees (or
//! has to guess about) the player's own playback or a shifted voice.
//!
//! `Strong` also closes a gate between words. RNNoise reports how likely each block is speech; a key press
//! or mouse click looks like speech for a single block, speech keeps looking like speech, so the gate looks
//! 20 ms ahead and opens only for sound that is speech-like for three blocks running. Everything
//! else is turned down (not silenced), with a short hold so word endings are not clipped. That is what
//! takes out typing and clicks that RNNoise alone lets through. The look-ahead costs 20 ms in `Strong`
//! only. docs/architecture/AUDIO-MIXER.md.

use nnnoiseless::DenoiseState;
use std::f32::consts::PI as PI_F32;

use crate::voice_fx::BLOCK;

/// Mains hum and its first harmonics, for 50 Hz and 60 Hz supplies. Each is cut with a very narrow notch
/// (about 3 Hz wide), so a voice, whose pitch moves, is not noticeably touched. RNNoise treats a steady
/// tone as speech and lets some of these through (120 Hz was passed at full strength in a measurement).
const HUM_HZ: [f32; 10] = [
    50.0, 60.0, 100.0, 120.0, 150.0, 180.0, 200.0, 240.0, 300.0, 360.0,
];
/// Notch sharpness: the centre frequency divided by the width of the cut.
const NOTCH_Q: f32 = 40.0;

/// One notch (a biquad band-stop filter).
#[derive(Clone)]
struct Notch {
    b: [f32; 3],
    a: [f32; 2],
    z: [f32; 2],
}

impl Notch {
    fn new(freq: f32, sample_rate: f32) -> Self {
        let w0 = 2.0 * PI_F32 * freq / sample_rate;
        let alpha = w0.sin() / (2.0 * NOTCH_Q);
        let a0 = 1.0 + alpha;
        Self {
            b: [1.0 / a0, -2.0 * w0.cos() / a0, 1.0 / a0],
            a: [-2.0 * w0.cos() / a0, (1.0 - alpha) / a0],
            z: [0.0; 2],
        }
    }

    fn process(&mut self, x: f32) -> f32 {
        let y = self.b[0] * x + self.z[0];
        self.z[0] = self.b[1] * x - self.a[0] * y + self.z[1];
        self.z[1] = self.b[2] * x - self.a[1] * y;
        y
    }
}

/// RNNoise works on samples in the range of 16-bit audio, not -1 to 1.
const SCALE: f32 = 32_768.0;

/// How hard to filter. The words are the player's: Light keeps more of the room, Strong is for a loud one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum NoiseFilter {
    Off,
    /// Part of the room's sound stays, so it is gentler on a quiet voice.
    Light,
    #[default]
    Standard,
    /// Standard, plus a gate between words.
    Strong,
}

impl NoiseFilter {
    pub fn from_name(name: &str) -> Option<Self> {
        match name {
            "off" => Some(Self::Off),
            "light" => Some(Self::Light),
            "standard" => Some(Self::Standard),
            "strong" => Some(Self::Strong),
            _ => None,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Light => "light",
            Self::Standard => "standard",
            Self::Strong => "strong",
        }
    }

    /// How much of the filtered sound is used (the rest is the original).
    fn wet(self) -> f32 {
        match self {
            Self::Off => 0.0,
            Self::Light => 0.6,
            Self::Standard | Self::Strong => 1.0,
        }
    }
}

/// Speech probability at which `Strong` treats a block as speech-like (real speech is mostly above 0.9;
/// a key press is a brief 0.2 to 0.9).
const GATE_THRESHOLD: f32 = 0.5;
/// Blocks the gate stays open after the last speech-like stretch (100 ms), so words are not clipped.
const GATE_HOLD_BLOCKS: u32 = 10;
/// Blocks of look-ahead (20 ms): a block is judged with the two after it.
const LOOKAHEAD: usize = 2;
/// Of a block and the two after it, this many must be speech-like for the gate to open (all three: a click
/// looks like speech for two blocks, because RNNoise answers one block late).
const SUSTAINED: usize = 3;
/// Gain of a closed gate: about -20 dB, not silence, so the line never sounds dead.
const GATE_FLOOR: f32 = 0.1;
/// How far the gate gain may move in one block (it opens at once and closes over about 30 ms).
const GATE_CLOSE_STEP: f32 = 0.3;

pub struct Denoiser {
    state: Box<DenoiseState<'static>>,
    level: NoiseFilter,
    hold: u32,
    gate: f32,
    /// Blocks waiting for the look-ahead (`Strong` only): the filtered block, the original, the speech
    /// probability.
    pending: std::collections::VecDeque<(Vec<f32>, f32)>,
    /// The first block RNNoise returns is a fade-in from nothing; it is dropped, so there is one block
    /// (10 ms) of silence-then-voice at the start of a call rather than a click.
    first: bool,
    /// The previous input block. RNNoise's output is one block (10 ms) late, so `Light` blends its
    /// filtered sound with this, not with the current block: blending with the current block made a
    /// 10 ms comb filter (deep notches every 100 Hz, from 50 Hz up), a thin, phasey "car radio" sound.
    previous: Vec<f32>,
    hum: Vec<Notch>,
}

impl Denoiser {
    pub fn new(level: NoiseFilter) -> Self {
        Self {
            state: DenoiseState::new(),
            level,
            hold: 0,
            gate: 1.0,
            pending: std::collections::VecDeque::new(),
            first: true,
            previous: vec![0.0; BLOCK],
            hum: HUM_HZ.iter().map(|f| Notch::new(*f, 48_000.0)).collect(),
        }
    }

    pub fn level(&self) -> NoiseFilter {
        self.level
    }

    pub fn set_level(&mut self, level: NoiseFilter) {
        self.level = level;
        self.hold = 0;
        self.gate = 1.0;
        self.pending.clear();
    }

    /// One 10 ms block in, one out (in `Strong`, the block from 20 ms earlier, so the first two are silent).
    pub fn process(&mut self, block: &[f32]) -> Vec<f32> {
        debug_assert_eq!(block.len(), BLOCK);
        if self.level == NoiseFilter::Off {
            self.previous.copy_from_slice(block);
            return block.to_vec();
        }
        // Hum first, so the network is not asked to judge a steady tone.
        let input: Vec<f32> = block
            .iter()
            .map(|s| self.hum.iter_mut().fold(*s, |x, notch| notch.process(x)) * SCALE)
            .collect();
        let mut clean = vec![0.0f32; BLOCK];
        let speech = self.state.process_frame(&mut clean, &input);
        // The dry sound in step with RNNoise's output, which is one block late.
        let dry = std::mem::replace(&mut self.previous, block.to_vec());
        if std::mem::take(&mut self.first) {
            return block.to_vec();
        }
        let wet = self.level.wet();
        let mixed: Vec<f32> = dry
            .iter()
            .zip(&clean)
            .map(|(dry, wetted)| wet * (wetted / SCALE) + (1.0 - wet) * dry)
            .collect();
        if self.level != NoiseFilter::Strong {
            return mixed;
        }
        // Look ahead: hold each block back until the next two have been heard, then decide its gate.
        self.pending.push_back((mixed, speech));
        if self.pending.len() <= LOOKAHEAD {
            return vec![0.0; BLOCK];
        }
        let ahead = self
            .pending
            .iter()
            .take(LOOKAHEAD + 1)
            .filter(|(_, p)| *p >= GATE_THRESHOLD)
            .count();
        let (oldest, _) = self.pending.pop_front().expect("just checked the length");
        let gate = self.next_gate(ahead >= SUSTAINED);
        oldest.iter().map(|s| (s * gate).clamp(-1.0, 1.0)).collect()
    }

    /// The gate's gain for this block: open at once for sustained speech, held, then closed gradually.
    fn next_gate(&mut self, speech: bool) -> f32 {
        if speech {
            self.hold = GATE_HOLD_BLOCKS;
            self.gate = 1.0;
        } else if self.hold > 0 {
            self.hold -= 1;
        } else {
            self.gate = (self.gate - GATE_CLOSE_STEP).max(GATE_FLOOR);
        }
        self.gate
    }
}

#[cfg(test)]
#[path = "../../test/engine/denoise.rs"]
mod tests;
