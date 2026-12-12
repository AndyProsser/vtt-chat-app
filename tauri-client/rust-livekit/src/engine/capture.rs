//! What happens to each 10 ms block of microphone before it is sent: volume, WebRTC's cleaning (echo,
//! noise, level), RNNoise's background-noise filter (when chosen), a level reading of what is left, and last
//! the DM's character voice.
//!
//! The order matters. The canceller must see the microphone as it came in, because the echo in it is a
//! copy of what we played; a pitch-shifted echo is no longer a copy and would not be cancelled. So the
//! voice effect runs *after* cleaning, which is exactly what the platform path could not do.

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

use crate::voice_fx::{Voice, VoiceFx, BLOCK};

use super::denoise::{Denoiser, NoiseFilter};
use super::processing::Processing;
use super::voice_tone::{VoicePreset, VoiceTone};

/// A microphone level the interface can read at any time: 0 (silent) to 1 (full scale), on a decibel
/// scale from −60 dB, falling away gently so a meter does not flicker.
#[derive(Clone, Default)]
pub struct Level(Arc<AtomicU32>);

impl Level {
    pub fn get(&self) -> f32 {
        f32::from_bits(self.0.load(Ordering::Relaxed))
    }

    fn update(&self, block: &[f32]) {
        let peak = block.iter().fold(0.0f32, |m, s| m.max(s.abs()));
        let now = if peak <= 0.001 {
            0.0
        } else {
            ((20.0 * peak.log10() + 60.0) / 60.0).clamp(0.0, 1.0)
        };
        let shown = now.max(self.get() * 0.9);
        self.0.store(shown.to_bits(), Ordering::Relaxed);
    }
}

pub struct CapturePipeline {
    gain: f32,
    level: Level,
    processing: Arc<Mutex<Processing>>,
    denoise: Denoiser,
    tone: VoiceTone,
    fx: VoiceFx,
    /// When set, every block as it reaches the tone stage is copied here (the voice test's recording).
    tap: Option<Arc<Mutex<Vec<f32>>>>,
}

impl CapturePipeline {
    pub fn new(processing: Arc<Mutex<Processing>>, level: Level) -> Self {
        Self {
            gain: 1.0,
            level,
            processing,
            denoise: Denoiser::new(NoiseFilter::Off),
            // Off until the app says otherwise, so the engine's own tests hear the signal unchanged.
            tone: VoiceTone::new(VoicePreset::OFF),
            fx: VoiceFx::new(Voice::NORMAL),
            tap: None,
        }
    }

    /// Microphone volume: 1 as the device gives it, up to 4 for a quiet one. Applied before cleaning, so
    /// the gain-control stage sees the level the player chose.
    pub fn set_gain(&mut self, gain: f32) {
        self.gain = gain.clamp(0.0, 4.0);
    }

    /// How hard to filter background noise (fans, air conditioning, typing); live, any time.
    pub fn set_noise_filter(&mut self, level: NoiseFilter) {
        if level != self.denoise.level() {
            self.denoise.set_level(level);
        }
    }

    /// Copies the cleaned voice, just before the tone stage, into `tap` (or stops doing so for `None`).
    pub fn set_tap(&mut self, tap: Option<Arc<Mutex<Vec<f32>>>>) {
        self.tap = tap;
    }

    /// The tone of the voice that is sent (`off`, `natural`, `warm`, `broadcast`); live, any time.
    pub fn set_voice_preset(&mut self, preset: VoicePreset) {
        self.tone.set_preset(preset);
    }

    /// Changing voice starts a fresh effect: the shifters hold a little state that must not leak across.
    pub fn set_voice(&mut self, voice: Voice) {
        if voice != self.fx.voice() {
            self.fx = VoiceFx::new(voice);
        }
    }

    pub fn voice(&self) -> Voice {
        self.fx.voice()
    }

    /// Extra delay the chosen voice adds, in milliseconds.
    pub fn latency_ms(&self) -> f32 {
        self.fx.latency_ms()
    }

    pub fn process(&mut self, block: &[f32]) -> Vec<f32> {
        debug_assert_eq!(block.len(), BLOCK);
        let scaled: Vec<f32> = block
            .iter()
            .map(|s| (s * self.gain).clamp(-1.0, 1.0))
            .collect();
        let cleaned = self
            .processing
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clean(&scaled);
        // Then RNNoise (when chosen), so the meter and everyone else hear the filtered sound.
        let cleaned = self.denoise.process(&cleaned);
        if let Some(tap) = &self.tap {
            tap.lock()
                .unwrap_or_else(|e| e.into_inner())
                .extend_from_slice(&cleaned);
        }
        // Then the voice preset: what the filters took away, a little of it given back as tone.
        let cleaned = self.tone.process(&cleaned);
        // The meter shows what is sent (after echo, noise and gain control), so typing the cleaner
        // removes does not pin it, and it matches what other people hear.
        self.level.update(&cleaned);
        let mut out = vec![0.0; BLOCK];
        self.fx.process(&cleaned, &mut out);
        out
    }
}

#[cfg(test)]
#[path = "../../test/engine/capture.rs"]
mod tests;
