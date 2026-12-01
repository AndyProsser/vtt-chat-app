//! WebRTC's audio processing (echo cancellation, noise suppression, high-pass, gain control) applied
//! to samples we hold, instead of inside the platform audio layer. The mixer engine owns both sides of
//! the sound card, so it can tell the canceller exactly what was played (the "reverse" stream) and
//! clean the microphone against it, which is what lets echo cancellation work for a character voice
//! and for everything the app plays itself.

use livekit::webrtc::native::apm::AudioProcessingModule;

use crate::voice_fx::{BLOCK, SAMPLE_RATE};

/// Which of WebRTC's stages to run.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ProcessingOptions {
    pub echo_cancellation: bool,
    pub noise_suppression: bool,
    pub gain_control: bool,
    pub high_pass: bool,
}

impl Default for ProcessingOptions {
    fn default() -> Self {
        Self {
            echo_cancellation: true,
            noise_suppression: true,
            gain_control: true,
            high_pass: true,
        }
    }
}

/// One canceller shared by the capture side (`clean`) and the playback side (`played`). 10 ms mono
/// blocks at 48 kHz in, the same out.
pub struct Processing {
    apm: AudioProcessingModule,
}

fn to_i16(block: &[f32]) -> Vec<i16> {
    block
        .iter()
        .map(|s| (s.clamp(-1.0, 1.0) * i16::MAX as f32) as i16)
        .collect()
}

impl Processing {
    pub fn new(options: ProcessingOptions) -> Self {
        Self {
            apm: AudioProcessingModule::new(
                options.echo_cancellation,
                options.gain_control,
                options.high_pass,
                options.noise_suppression,
            ),
        }
    }

    /// Tells the canceller how long after being played a sound reaches the microphone (output buffer
    /// plus input buffer, in milliseconds). A good estimate converges faster; a wrong one only slows it.
    pub fn set_delay_ms(&mut self, delay_ms: i32) {
        let _ = self.apm.set_stream_delay_ms(delay_ms.clamp(0, 500));
    }

    /// The block that is about to leave the speakers. Must be called for every playback block, in order.
    pub fn played(&mut self, block: &[f32]) {
        debug_assert_eq!(block.len(), BLOCK);
        let mut samples = to_i16(block);
        let _ = self
            .apm
            .process_reverse_stream(&mut samples, SAMPLE_RATE as i32, 1);
    }

    /// A block from the microphone, returned with echo, noise and (optionally) level problems removed.
    pub fn clean(&mut self, block: &[f32]) -> Vec<f32> {
        debug_assert_eq!(block.len(), BLOCK);
        let mut samples = to_i16(block);
        let _ = self.apm.process_stream(&mut samples, SAMPLE_RATE as i32, 1);
        samples
            .iter()
            .map(|s| *s as f32 / i16::MAX as f32)
            .collect()
    }
}

#[cfg(test)]
#[path = "../../test/engine/processing.rs"]
mod tests;
