//! Streaming sample-rate conversion by linear interpolation. It keeps its position between calls, so the
//! device's irregular chunk sizes join up without clicks. Linear interpolation is not hi-fi (a little
//! aliasing when going down), which is fine for speech; most devices run at 48 kHz and skip it entirely.

pub struct Rate {
    /// Input samples consumed per output sample.
    step: f64,
    passthrough: bool,
    pending: Vec<f32>,
    pos: f64,
}

impl Rate {
    pub fn new(from_hz: u32, to_hz: u32) -> Self {
        Self {
            step: f64::from(from_hz) / f64::from(to_hz),
            passthrough: from_hz == to_hz,
            pending: Vec::new(),
            pos: 0.0,
        }
    }

    /// Appends the converted `input` to `out`.
    pub fn process(&mut self, input: &[f32], out: &mut Vec<f32>) {
        if self.passthrough {
            out.extend_from_slice(input);
            return;
        }
        self.pending.extend_from_slice(input);
        // Needs one sample of look-ahead to interpolate.
        while self.pos + 1.0 < self.pending.len() as f64 {
            let i = self.pos as usize;
            let frac = (self.pos - i as f64) as f32;
            out.push(self.pending[i] * (1.0 - frac) + self.pending[i + 1] * frac);
            self.pos += self.step;
        }
        let used = (self.pos as usize).min(self.pending.len());
        self.pending.drain(..used);
        self.pos -= used as f64;
    }
}

#[cfg(test)]
#[path = "../../test/engine/rate.rs"]
mod tests;
