//! Which microphone and speaker the player chose. Kept beside the account file; `None` means "the
//! system default". A saved id for a device that has since been unplugged is harmless: it matches
//! nothing, so the default stays in use.

use std::path::Path;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AudioPrefs {
    pub input: Option<String>,
    pub output: Option<String>,
    /// `"platform"` for WebRTC's platform audio layer (the fallback); anything else (or nothing) is
    /// the app's own engine, the default since 0.5.2.
    pub engine: Option<String>,
    /// Microphone volume (mixer engine only), 0 to 4; `None` is 1.
    pub mic_gain: Option<f32>,
    /// Adjust the microphone volume automatically; `None` is on. Fixed for the length of a call.
    pub auto_gain: Option<bool>,
    /// The player wears headphones, so no echo cancelling: WebRTC's echo canceller (and the high-pass it
    /// forces on) processes the voice at 32 kHz and cuts the top of it, and turns 6 to 12 kHz down while
    /// others talk (measured 2026-12-11, `examples/voice_spectrum.rs`). `None` is off (cancelling on), which
    /// is safe for speakers. Fixed for the length of a call.
    pub headphones: Option<bool>,
    /// Background-noise filter strength (mixer engine only): `off`, `light`, `standard` or `strong`;
    /// `None` is standard.
    pub noise_filter: Option<String>,
    /// The tone of your voice as others hear it (mixer engine only): `off`, `natural`, `warm` or
    /// `broadcast`; `None` is natural.
    pub voice_preset: Option<String>,
    /// Each person's volume (mixer engine only), by account id, 0 to 2.
    pub volumes: std::collections::HashMap<String, f32>,
}

const FILE_NAME: &str = "audio.json";

impl AudioPrefs {
    /// Missing or unreadable files are just "no choice yet".
    pub fn load(dir: &Path) -> Self {
        std::fs::read_to_string(dir.join(FILE_NAME))
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, dir: &Path) -> std::io::Result<()> {
        std::fs::create_dir_all(dir)?;
        std::fs::write(
            dir.join(FILE_NAME),
            serde_json::to_string_pretty(self).map_err(std::io::Error::other)?,
        )
    }

    pub fn noise_filter_level(&self) -> rust_livekit::engine::denoise::NoiseFilter {
        self.noise_filter
            .as_deref()
            .and_then(rust_livekit::engine::denoise::NoiseFilter::from_name)
            .unwrap_or_default()
    }

    pub fn voice_preset_level(&self) -> rust_livekit::engine::voice_tone::VoicePreset {
        self.voice_preset
            .as_deref()
            .and_then(rust_livekit::engine::voice_tone::VoicePreset::from_name)
            .unwrap_or_default()
    }

    pub fn auto_gain_on(&self) -> bool {
        self.auto_gain.unwrap_or(true)
    }

    pub fn headphones_on(&self) -> bool {
        self.headphones.unwrap_or(false)
    }

    pub fn uses_mixer(&self) -> bool {
        self.engine.as_deref() != Some("platform")
    }

    /// The engine for the next call: the player's choice, which `VTT_AUDIO_BACKEND=platform` (given
    /// as `env`) overrides for one run of the app.
    pub fn backend(&self, env: Option<&str>) -> rust_livekit::AudioBackend {
        if self.uses_mixer() && env != Some("platform") {
            rust_livekit::AudioBackend::Mixer
        } else {
            rust_livekit::AudioBackend::Platform
        }
    }

    /// Sets one side (`input` or `output`); anything else is refused.
    pub fn with(mut self, kind: &str, id: Option<String>) -> Result<Self, String> {
        match kind {
            "input" => self.input = id,
            "output" => self.output = id,
            other => return Err(format!("unknown device kind: {other}")),
        }
        Ok(self)
    }
}

#[cfg(test)]
#[path = "../test/audio_prefs.rs"]
mod tests;
