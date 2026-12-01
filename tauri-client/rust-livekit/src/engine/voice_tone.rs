//! Voice presets: the tone of the voice that is sent. Everything before this stage takes something away
//! (echo, noise, the low rumble); this one gives a little back, so a good headset has something to reproduce.
//! It is an equaliser (a low shelf for body, a dip for boxiness, a lift for presence, a high shelf for air)
//! followed by a gentle compressor that evens out loud and quiet words, and a soft limiter so the boost
//! can never clip.
//!
//! It runs after the noise filter and before the level meter and the DM's character voice, on the 10 ms,
//! 48 kHz mono blocks the engine already works in. It is a few biquads and one envelope follower per
//! block: far below the cost of the echo canceller. docs/architecture/AUDIO-MIXER.md.

use std::f32::consts::PI;

use crate::catalog::{catalog, Band, Compression, ToneDef};
use crate::voice_fx::{BLOCK, SAMPLE_RATE};

/// How the voice should sound to everyone else: a place in the catalogue (`voices.json`, `catalog.rs`), where the
/// EQ bands and compressor of each preset live. `OFF` sends the cleaned microphone untouched.
///
/// The shipped presets were retuned on 2026-11-27 after Andy's first listen: "quite high-pitched", "could all go a
/// little deeper", Broadcast best. EQ cannot change pitch, only balance, so the fix was more low end and body
/// (150 to 250 Hz) and less lift above 3 kHz.
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct VoicePreset(usize);

impl std::fmt::Debug for VoicePreset {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "VoicePreset({})", self.name())
    }
}

impl Default for VoicePreset {
    /// The preset a new install starts with (the catalogue marks it).
    fn default() -> Self {
        Self(catalog().default_tone_index())
    }
}

impl VoicePreset {
    /// Sends the cleaned microphone untouched. Always the first in the catalogue.
    pub const OFF: VoicePreset = VoicePreset(0);

    /// Every preset, in catalogue order.
    pub fn all() -> impl Iterator<Item = VoicePreset> {
        (0..catalog().tones.len()).map(VoicePreset)
    }

    pub fn from_name(name: &str) -> Option<Self> {
        Self::all().find(|p| p.name() == name)
    }

    pub fn name(self) -> &'static str {
        &self.def().name
    }

    fn def(self) -> &'static ToneDef {
        &catalog().tones[self.0]
    }
}

/// One biquad filter section (RBJ cookbook), direct form II transposed.
#[derive(Clone)]
struct Biquad {
    b: [f32; 3],
    a: [f32; 2],
    z: [f32; 2],
}

impl Biquad {
    fn new(band: Band) -> Self {
        let fs = SAMPLE_RATE as f32;
        let (hz, db) = match band {
            Band::LowShelf { hz, db } | Band::HighShelf { hz, db } | Band::Peak { hz, db, .. } => {
                (hz, db)
            }
        };
        let a = 10f32.powf(db / 40.0);
        let w0 = 2.0 * PI * hz / fs;
        let (sin, cos) = (w0.sin(), w0.cos());
        let (b0, b1, b2, a0, a1, a2) = match band {
            Band::Peak { q, .. } => {
                let alpha = sin / (2.0 * q);
                (
                    1.0 + alpha * a,
                    -2.0 * cos,
                    1.0 - alpha * a,
                    1.0 + alpha / a,
                    -2.0 * cos,
                    1.0 - alpha / a,
                )
            }
            Band::LowShelf { .. } => {
                // Shelf slope 1: alpha = sin/2 * sqrt(2).
                let alpha = sin / 2.0 * 2f32.sqrt();
                let t = 2.0 * a.sqrt() * alpha;
                (
                    a * ((a + 1.0) - (a - 1.0) * cos + t),
                    2.0 * a * ((a - 1.0) - (a + 1.0) * cos),
                    a * ((a + 1.0) - (a - 1.0) * cos - t),
                    (a + 1.0) + (a - 1.0) * cos + t,
                    -2.0 * ((a - 1.0) + (a + 1.0) * cos),
                    (a + 1.0) + (a - 1.0) * cos - t,
                )
            }
            Band::HighShelf { .. } => {
                let alpha = sin / 2.0 * 2f32.sqrt();
                let t = 2.0 * a.sqrt() * alpha;
                (
                    a * ((a + 1.0) + (a - 1.0) * cos + t),
                    -2.0 * a * ((a - 1.0) + (a + 1.0) * cos),
                    a * ((a + 1.0) + (a - 1.0) * cos - t),
                    (a + 1.0) - (a - 1.0) * cos + t,
                    2.0 * ((a - 1.0) - (a + 1.0) * cos),
                    (a + 1.0) - (a - 1.0) * cos - t,
                )
            }
        };
        Self {
            b: [b0 / a0, b1 / a0, b2 / a0],
            a: [a1 / a0, a2 / a0],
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

/// Envelope times: quick enough to catch a loud syllable, slow enough not to pump on every word.
const ATTACK_MS: f32 = 5.0;
const RELEASE_MS: f32 = 150.0;
/// How far below the threshold the make-up gain fades in from nothing.
const MAKEUP_FADE_DB: f32 = 15.0;
/// Where the soft limiter starts to bend a peak (it never exceeds full scale).
const LIMIT_KNEE: f32 = 0.9;

pub struct VoiceTone {
    preset: VoicePreset,
    bands: Vec<Biquad>,
    compression: Option<Compression>,
    /// Smoothed level, in the linear domain.
    envelope: f32,
    attack: f32,
    release: f32,
}

impl VoiceTone {
    pub fn new(preset: VoicePreset) -> Self {
        let per_ms = SAMPLE_RATE as f32 / 1000.0;
        Self {
            preset,
            bands: preset
                .def()
                .bands
                .iter()
                .copied()
                .map(Biquad::new)
                .collect(),
            compression: preset.def().compressor,
            envelope: 0.0,
            attack: 1.0 - (-1.0 / (ATTACK_MS * per_ms)).exp(),
            release: 1.0 - (-1.0 / (RELEASE_MS * per_ms)).exp(),
        }
    }

    pub fn preset(&self) -> VoicePreset {
        self.preset
    }

    pub fn set_preset(&mut self, preset: VoicePreset) {
        if preset != self.preset {
            *self = Self::new(preset);
        }
    }

    /// One block in, one block out, no added delay.
    pub fn process(&mut self, block: &[f32]) -> Vec<f32> {
        debug_assert_eq!(block.len(), BLOCK);
        if self.preset == VoicePreset::OFF {
            return block.to_vec();
        }
        block
            .iter()
            .map(|&x| {
                let shaped = self.bands.iter_mut().fold(x, |s, band| band.process(s));
                soft_limit(self.compress(shaped))
            })
            .collect()
    }

    fn compress(&mut self, x: f32) -> f32 {
        let Some(c) = self.compression else {
            return x;
        };
        let level = x.abs();
        let coeff = if level > self.envelope {
            self.attack
        } else {
            self.release
        };
        self.envelope += (level - self.envelope) * coeff;
        let level_db = 20.0 * self.envelope.max(1e-6).log10();
        let over = (level_db - c.threshold_db).max(0.0);
        // The make-up gain fades in over the 15 dB below the threshold instead of switching on, so the room
        // between words (the reverb tail, the breath) is not lifted with the voice. A hard 12 dB switch did
        // exactly that in 0.6.6-dev.3 and was heard as "a bit much reverb" (Andy, 2026-11-27).
        let ramp =
            ((level_db - (c.threshold_db - MAKEUP_FADE_DB)) / MAKEUP_FADE_DB).clamp(0.0, 1.0);
        let gain_db = c.makeup_db * ramp - over * (1.0 - 1.0 / c.ratio);
        x * 10f32.powf(gain_db / 20.0)
    }
}

/// Passes anything below the knee unchanged and bends what is above it towards, never past, full scale.
fn soft_limit(x: f32) -> f32 {
    let a = x.abs();
    if a <= LIMIT_KNEE {
        x
    } else {
        x.signum()
            * (LIMIT_KNEE + (1.0 - LIMIT_KNEE) * ((a - LIMIT_KNEE) / (1.0 - LIMIT_KNEE)).tanh())
    }
}

#[cfg(test)]
#[path = "../../test/engine/voice_tone.rs"]
mod tests;
