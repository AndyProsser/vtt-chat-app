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
///
/// WebRTC's processing runs at 32 kHz inside whenever its echo canceller, high-pass or noise suppression is
/// on, so everything above about 12 kHz is lost (-18 dB at 18 kHz, measured with `examples/voice_spectrum.rs`
/// on 2026-12-11); gain control alone leaves the full band alone. So without echo cancelling (headphones) the
/// high-pass is ours, a Butterworth at [`HIGH_PASS_HZ`], and WebRTC sees only gain control.
pub struct Processing {
    apm: AudioProcessingModule,
    high_pass: Option<HighPass>,
}

/// Our own high-pass: what WebRTC's does (take out rumble, desk thumps and breath pops), at the full band.
pub const HIGH_PASS_HZ: f32 = 80.0;

/// A second-order Butterworth high-pass (Q 0.707).
struct HighPass {
    b: [f32; 3],
    a: [f32; 2],
    z: [f32; 2],
}

impl HighPass {
    fn new(cutoff_hz: f32) -> Self {
        let w0 = 2.0 * std::f32::consts::PI * cutoff_hz / SAMPLE_RATE as f32;
        let alpha = w0.sin() / (2.0 * std::f32::consts::FRAC_1_SQRT_2);
        let cos = w0.cos();
        let a0 = 1.0 + alpha;
        Self {
            b: [
                (1.0 + cos) / 2.0 / a0,
                -(1.0 + cos) / a0,
                (1.0 + cos) / 2.0 / a0,
            ],
            a: [-2.0 * cos / a0, (1.0 - alpha) / a0],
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

fn to_i16(block: &[f32]) -> Vec<i16> {
    block
        .iter()
        .map(|s| (s.clamp(-1.0, 1.0) * i16::MAX as f32) as i16)
        .collect()
}

impl Processing {
    pub fn new(options: ProcessingOptions) -> Self {
        // The echo canceller forces WebRTC's high-pass on anyway; without it, ours keeps the full band.
        let own_high_pass = options.high_pass && !options.echo_cancellation;
        Self {
            apm: AudioProcessingModule::new(
                options.echo_cancellation,
                options.gain_control,
                options.high_pass && !own_high_pass,
                options.noise_suppression,
            ),
            high_pass: own_high_pass.then(|| HighPass::new(HIGH_PASS_HZ)),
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
        let mut samples = match &mut self.high_pass {
            Some(filter) => to_i16(&block.iter().map(|s| filter.process(*s)).collect::<Vec<_>>()),
            None => to_i16(block),
        };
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
