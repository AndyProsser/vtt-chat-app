//! The DM's character voices: a name, a recipe, and a block processor. The recipes are data (`voices.json`, see
//! `catalog.rs`); this file only knows how to run each kind of stage.

use std::f32::consts::PI;

use super::dsp::{Echo, LowPass, Wobble};
use super::pitch::PitchShifter;
use super::SAMPLE_RATE;
use crate::catalog::{catalog, CharacterDef, Stage};

/// One character voice: a place in the catalogue. Cheap to copy and compare.
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Voice(usize);

impl std::fmt::Debug for Voice {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Voice({})", self.name())
    }
}

impl Voice {
    /// The DM's own voice; the effect path is not used at all. Always the first in the catalogue.
    pub const NORMAL: Voice = Voice(0);

    /// Every voice, in catalogue order.
    pub fn all() -> impl Iterator<Item = Voice> {
        (0..catalog().characters.len()).map(Voice)
    }

    pub fn name(self) -> &'static str {
        &self.def().name
    }

    pub fn from_name(name: &str) -> Option<Voice> {
        let name = name.trim();
        Voice::all().find(|v| v.name().eq_ignore_ascii_case(name))
    }

    /// Whether this voice runs through our own capture (no echo cancellation) rather than the platform's.
    pub fn uses_effect_path(self) -> bool {
        self.def().effect
    }

    fn def(self) -> &'static CharacterDef {
        &catalog().characters[self.0]
    }
}

/// A stage that works one sample at a time, with whatever it remembers.
enum Step {
    Ring { step: f32, dry: f32, phase: f32 },
    Growl { step: f32, depth: f32, phase: f32 },
    Drive { amount: f32, norm: f32 },
    Echo(Echo),
    Wobble(Wobble),
    LowPass(LowPass),
    Ceiling,
}

impl Step {
    fn apply(&mut self, x: f32) -> f32 {
        match self {
            Step::Ring { step, dry, phase } => {
                let carrier = (2.0 * PI * *phase).sin();
                *phase = (*phase + *step) % 1.0;
                x * (*dry + (1.0 - *dry) * carrier)
            }
            Step::Growl { step, depth, phase } => {
                let rumble = 1.0 - *depth * (0.5 + 0.5 * (2.0 * PI * *phase).sin());
                *phase = (*phase + *step) % 1.0;
                x * rumble
            }
            Step::Drive { amount, norm } => (x * *amount).tanh() / *norm,
            Step::Echo(echo) => echo.process(x),
            Step::Wobble(wobble) => wobble.process(x),
            Step::LowPass(low_pass) => low_pass.process(x),
            Step::Ceiling => soft_ceiling(x),
        }
    }
}

/// A second, lower voice layered under the first.
struct Layer {
    shifter: PitchShifter,
    main_gain: f32,
    gain: f32,
}

/// Turns blocks of the DM's microphone into the chosen voice. Create one per voice; switching voice
/// means a new `VoiceFx` (the shifters carry a little state that must not leak between voices).
pub struct VoiceFx {
    voice: Voice,
    shifter: Option<PitchShifter>,
    layer: Option<Layer>,
    steps: Vec<Step>,
}

impl VoiceFx {
    pub fn new(voice: Voice) -> Self {
        let mut shifter = None;
        let mut layer = None;
        let mut steps = Vec::new();
        let rate = SAMPLE_RATE as f32;
        for stage in &voice.def().stages {
            match *stage {
                Stage::Pitch { ratio, window } => shifter = Some(PitchShifter::new(ratio, window)),
                Stage::Layer {
                    ratio,
                    window,
                    main_gain,
                    gain,
                } => {
                    layer = Some(Layer {
                        shifter: PitchShifter::new(ratio, window),
                        main_gain,
                        gain,
                    })
                }
                Stage::Growl { hz, depth } => steps.push(Step::Growl {
                    step: hz / rate,
                    depth,
                    phase: 0.0,
                }),
                Stage::Drive { amount } => steps.push(Step::Drive {
                    amount,
                    norm: amount.tanh(),
                }),
                Stage::Echo { ms, feedback, mix } => {
                    steps.push(Step::Echo(Echo::new(ms, feedback, mix)))
                }
                Stage::Wobble {
                    rate_hz,
                    base_ms,
                    depth_ms,
                } => steps.push(Step::Wobble(Wobble::new(rate_hz, base_ms, depth_ms))),
                Stage::LowPass { hz } => steps.push(Step::LowPass(LowPass::new(hz))),
                Stage::Ring { hz, dry } => steps.push(Step::Ring {
                    step: hz / rate,
                    dry,
                    phase: 0.0,
                }),
                Stage::Ceiling => steps.push(Step::Ceiling),
            }
        }
        Self {
            voice,
            shifter,
            layer,
            steps,
        }
    }

    pub fn voice(&self) -> Voice {
        self.voice
    }

    /// Extra delay this voice adds, in milliseconds.
    pub fn latency_ms(&self) -> f32 {
        let wobble = self.steps.iter().find_map(|s| match s {
            Step::Wobble(w) => Some(w.latency_samples()),
            _ => None,
        });
        let samples = [
            self.shifter.as_ref().map(PitchShifter::latency_samples),
            self.layer.as_ref().map(|l| l.shifter.latency_samples()),
            wobble,
        ]
        .into_iter()
        .flatten()
        .max()
        .unwrap_or(0);
        samples as f32 * 1000.0 / SAMPLE_RATE as f32
    }

    pub fn process(&mut self, input: &[f32], output: &mut [f32]) {
        debug_assert_eq!(input.len(), output.len());
        match &mut self.shifter {
            Some(shifter) => shifter.process(input, output),
            None => output.copy_from_slice(input),
        }
        if let Some(layer) = &mut self.layer {
            let mut low = vec![0.0; input.len()];
            layer.shifter.process(input, &mut low);
            for (y, l) in output.iter_mut().zip(&low) {
                *y = *y * layer.main_gain + l * layer.gain;
            }
        }
        if !self.steps.is_empty() {
            for y in output.iter_mut() {
                *y = self.steps.iter_mut().fold(*y, |x, step| step.apply(x));
            }
        }
    }
}

/// A gentle ceiling so layered or echoed voices can never pass full scale.
fn soft_ceiling(x: f32) -> f32 {
    x.tanh()
}

#[cfg(test)]
#[path = "../../test/voice_fx/effects.rs"]
mod tests;
