//! Streaming sample-rate conversion with a windowed-sinc filter (band-limited interpolation). It keeps its
//! position and a little history between calls, so the device's irregular chunk sizes join up without clicks.
//!
//! Why not linear interpolation (what this was until 0.8.3): for a headset that runs at 44.1 kHz (common
//! for Bluetooth and some USB headsets) linear interpolation rolls off the top of the voice (measured going
//! 44.1 to 48 kHz: -1.5 dB at 10 kHz, -3 dB at 15 kHz) and adds images and aliasing on top. Both dull a
//! voice next to Discord. This filter is flat (within 0.05 dB) to 17 kHz, -1.6 dB at 19 kHz, and removes
//! what is above its cut-off.
//!
//! The kernel is a sinc with a Blackman–Harris window, 16 zero crossings each side, read from a table
//! (128 points per input sample, linear between points). Its cut-off sits at 92 % of the lower of the two
//! Nyquist frequencies (about 20.3 kHz for 44.1 ↔ 48 kHz; the window's transition band starts lower, around 18 kHz), so it both smooths going up and removes
//! aliasing going down. Cost: about 36 multiply-adds per output sample, around 2 M a second for one
//! direction at 48 kHz: well under the echo canceller's. Delay: a fixed 19 input samples (0.4 ms at 44.1 kHz).
//! Most devices run at 48 kHz and skip all of this.

/// Zero crossings of the sinc on each side of the centre, at the filter's cut-off.
const ZERO_CROSSINGS: f64 = 16.0;
/// Table points per input sample.
const TABLE_STEPS: usize = 128;
/// The pass band, as a share of the lower Nyquist frequency. The rest is the transition band.
const PASS_BAND: f64 = 0.92;

pub struct Rate {
    /// Input samples consumed per output sample.
    step: f64,
    passthrough: bool,
    /// Input samples still needed: history behind `pos` and look-ahead in front of it.
    pending: Vec<f32>,
    /// The next output's position in `pending`, in input samples.
    pos: f64,
    /// Kernel half-width in input samples (taps each side).
    half: usize,
    /// The windowed sinc from 0 to `half` input samples, `TABLE_STEPS` points per sample (plus one spare).
    table: Vec<f32>,
}

impl Rate {
    pub fn new(from_hz: u32, to_hz: u32) -> Self {
        let step = f64::from(from_hz) / f64::from(to_hz);
        let passthrough = from_hz == to_hz;
        // Relative to the input's Nyquist: below 1 when going down, so the filter also removes aliasing.
        let cutoff = PASS_BAND * (1.0 / step).min(1.0);
        let half = (ZERO_CROSSINGS / cutoff).ceil() as usize;
        let table = if passthrough {
            Vec::new()
        } else {
            kernel_table(cutoff, half)
        };
        Self {
            step,
            passthrough,
            // Zeros for a full window of history and of look-ahead, so the very first input already produces
            // output. Without the look-ahead zeros the first call would come back short and the speakers would
            // ask the mixer for an extra block, which with no audio queued in reserve ran a stream dry and
            // restarted its pre-roll (caught by `a_44_1k_output_gets_the_right_amount_of_audio`). The cost is
            // a fixed delay of `half` input samples (about 0.4 ms), the same at every point in the stream.
            pending: vec![0.0; if passthrough { 0 } else { 2 * half }],
            pos: half as f64,
            half,
            table,
        }
    }

    /// Appends the converted `input` to `out`.
    pub fn process(&mut self, input: &[f32], out: &mut Vec<f32>) {
        if self.passthrough {
            out.extend_from_slice(input);
            return;
        }
        self.pending.extend_from_slice(input);
        // Each output needs `half` samples of look-ahead after the one at or before `pos`.
        while self.pos as usize + self.half < self.pending.len() {
            out.push(self.sample_at(self.pos));
            self.pos += self.step;
        }
        // Keep `half` samples of history behind the next output.
        let used = (self.pos as usize)
            .saturating_sub(self.half - 1)
            .min(self.pending.len());
        self.pending.drain(..used);
        self.pos -= used as f64;
    }

    /// One output sample at a fractional position in `pending` (which must have the window around it).
    fn sample_at(&self, pos: f64) -> f32 {
        let centre = pos as usize;
        let frac = pos - centre as f64;
        let first = centre + 1 - self.half;
        let (mut acc, mut weight) = (0.0f32, 0.0f32);
        for (k, sample) in self.pending[first..=centre + self.half].iter().enumerate() {
            // Distance in input samples from this tap to the output position.
            let distance = ((first + k) as f64 - centre as f64 - frac).abs();
            let w = self.kernel(distance);
            acc += sample * w;
            weight += w;
        }
        // Normalised, so a steady level passes through exactly whatever the position.
        if weight.abs() > f32::EPSILON {
            acc / weight
        } else {
            0.0
        }
    }

    fn kernel(&self, distance: f64) -> f32 {
        let at = distance * TABLE_STEPS as f64;
        let i = at as usize;
        if i + 1 >= self.table.len() {
            return 0.0;
        }
        let frac = (at - i as f64) as f32;
        self.table[i] + (self.table[i + 1] - self.table[i]) * frac
    }
}

/// The right half of the windowed sinc, sampled `TABLE_STEPS` times per input sample.
fn kernel_table(cutoff: f64, half: usize) -> Vec<f32> {
    use std::f64::consts::PI;
    let len = half * TABLE_STEPS + 2;
    (0..len)
        .map(|i| {
            let t = i as f64 / TABLE_STEPS as f64;
            if t >= half as f64 {
                return 0.0;
            }
            let x = PI * cutoff * t;
            let sinc = if x == 0.0 { 1.0 } else { x.sin() / x };
            // Blackman–Harris over the whole window (-half..half), evaluated at t.
            let n = (t + half as f64) / (2.0 * half as f64);
            let window = 0.35875 - 0.48829 * (2.0 * PI * n).cos() + 0.14128 * (4.0 * PI * n).cos()
                - 0.01168 * (6.0 * PI * n).cos();
            (cutoff * sinc * window) as f32
        })
        .collect()
}

#[cfg(test)]
#[path = "../../test/engine/rate.rs"]
mod tests;
