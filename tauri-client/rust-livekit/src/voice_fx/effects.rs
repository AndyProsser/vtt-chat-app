//! The DM's character voices: a name, a recipe, and a block processor.

use std::f32::consts::PI;

use super::dsp::{Echo, LowPass, Wobble};
use super::pitch::PitchShifter;
use super::SAMPLE_RATE;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Voice {
    /// The DM's own voice; the effect path is not used at all.
    Normal,
    /// Slower and deeper.
    Giant,
    /// Small and shrill.
    Imp,
    /// Metallic: a ring modulator over the voice.
    Robot,
    /// Very deep and growling: a low pitch driven into soft clipping.
    Demon,
    /// Huge and cavernous: an octave down with a rough growl and a long echo.
    Dragon,
    /// Booming and layered: the voice lowered, an octave-down voice under it, in a big hall.
    God,
    /// Slow, swaying pitch and a dulled, slurred tone.
    Drunk,
    /// Commanding: a little lower, firmly compressed, with a touch of room.
    Authoritative,
}

impl Voice {
    pub const ALL: [Voice; 9] = [
        Voice::Normal,
        Voice::Giant,
        Voice::Imp,
        Voice::Robot,
        Voice::Demon,
        Voice::Dragon,
        Voice::God,
        Voice::Drunk,
        Voice::Authoritative,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Voice::Normal => "normal",
            Voice::Giant => "giant",
            Voice::Imp => "imp",
            Voice::Robot => "robot",
            Voice::Demon => "demon",
            Voice::Dragon => "dragon",
            Voice::God => "god",
            Voice::Drunk => "drunk",
            Voice::Authoritative => "authoritative",
        }
    }

    pub fn from_name(name: &str) -> Option<Voice> {
        Voice::ALL
            .into_iter()
            .find(|v| v.name().eq_ignore_ascii_case(name.trim()))
    }
}

const ROBOT_HZ: f32 = 70.0;
const ROBOT_DRY: f32 = 0.3;
const DEMON_DRIVE: f32 = 2.5;
/// Dragon: a rough growl is the voice multiplied by a slow rumble.
const GROWL_HZ: f32 = 28.0;
const GROWL_DEPTH: f32 = 0.35;
const DRAGON_DRIVE: f32 = 2.0;
/// Authoritative: how hard the voice is pushed into the soft limiter.
const AUTHORITY_DRIVE: f32 = 1.6;

/// Turns blocks of the DM's microphone into the chosen voice. Create one per voice; switching voice
/// means a new `VoiceFx` (the shifters carry a little state that must not leak between voices).
pub struct VoiceFx {
    voice: Voice,
    shifter: Option<PitchShifter>,
    /// The second, lower voice layered under the first (God).
    sub: Option<PitchShifter>,
    echo: Option<Echo>,
    wobble: Option<Wobble>,
    tone: Option<LowPass>,
    /// Ring-modulator / growl phase in cycles.
    phase: f32,
}

impl VoiceFx {
    pub fn new(voice: Voice) -> Self {
        let shifter = match voice {
            Voice::Giant => Some(PitchShifter::new(0.72, 1920)),
            Voice::Imp => Some(PitchShifter::new(1.4, 1024)),
            Voice::Demon => Some(PitchShifter::new(0.6, 2048)),
            Voice::Dragon => Some(PitchShifter::new(0.5, 2048)),
            Voice::God => Some(PitchShifter::new(0.8, 1920)),
            Voice::Authoritative => Some(PitchShifter::new(0.9, 1920)),
            Voice::Normal | Voice::Robot | Voice::Drunk => None,
        };
        let sub = (voice == Voice::God).then(|| PitchShifter::new(0.5, 2048));
        let echo = match voice {
            Voice::Dragon => Some(Echo::new(70.0, 0.4, 0.35)),
            Voice::God => Some(Echo::new(95.0, 0.5, 0.3)),
            Voice::Authoritative => Some(Echo::new(32.0, 0.2, 0.18)),
            _ => None,
        };
        let wobble = (voice == Voice::Drunk).then(|| Wobble::new(0.9, 14.0, 9.0));
        let tone = (voice == Voice::Drunk).then(|| LowPass::new(3200.0));
        Self {
            voice,
            shifter,
            sub,
            echo,
            wobble,
            tone,
            phase: 0.0,
        }
    }

    pub fn voice(&self) -> Voice {
        self.voice
    }

    /// Extra delay this voice adds, in milliseconds.
    pub fn latency_ms(&self) -> f32 {
        let samples = [
            self.shifter.as_ref().map(PitchShifter::latency_samples),
            self.sub.as_ref().map(PitchShifter::latency_samples),
            self.wobble.as_ref().map(Wobble::latency_samples),
        ]
        .into_iter()
        .flatten()
        .max()
        .unwrap_or(0);
        samples as f32 * 1000.0 / SAMPLE_RATE as f32
    }

    pub fn process(&mut self, input: &[f32], output: &mut [f32]) {
        debug_assert_eq!(input.len(), output.len());
        match self.voice {
            Voice::Normal => output.copy_from_slice(input),
            Voice::Giant | Voice::Imp => self.shifter.as_mut().unwrap().process(input, output),
            Voice::Demon => {
                self.shifter.as_mut().unwrap().process(input, output);
                let norm = DEMON_DRIVE.tanh();
                for s in output.iter_mut() {
                    *s = (*s * DEMON_DRIVE).tanh() / norm;
                }
            }
            Voice::Dragon => {
                self.shifter.as_mut().unwrap().process(input, output);
                let step = GROWL_HZ / SAMPLE_RATE as f32;
                let norm = DRAGON_DRIVE.tanh();
                let echo = self.echo.as_mut().unwrap();
                for y in output.iter_mut() {
                    let rumble = 1.0 - GROWL_DEPTH * (0.5 + 0.5 * (2.0 * PI * self.phase).sin());
                    self.phase = (self.phase + step) % 1.0;
                    let growled = (*y * rumble * DRAGON_DRIVE).tanh() / norm;
                    *y = soft_ceiling(echo.process(growled));
                }
            }
            Voice::God => {
                let mut low = vec![0.0; input.len()];
                self.shifter.as_mut().unwrap().process(input, output);
                self.sub.as_mut().unwrap().process(input, &mut low);
                let echo = self.echo.as_mut().unwrap();
                for (y, l) in output.iter_mut().zip(&low) {
                    *y = soft_ceiling(echo.process(*y * 0.65 + l * 0.45));
                }
            }
            Voice::Drunk => {
                let wobble = self.wobble.as_mut().unwrap();
                let tone = self.tone.as_mut().unwrap();
                for (x, y) in input.iter().zip(output.iter_mut()) {
                    *y = tone.process(wobble.process(*x));
                }
            }
            Voice::Authoritative => {
                self.shifter.as_mut().unwrap().process(input, output);
                let norm = AUTHORITY_DRIVE.tanh();
                let echo = self.echo.as_mut().unwrap();
                for y in output.iter_mut() {
                    // Pushed into a soft limiter, so quiet and loud speech come out nearer in level.
                    let squeezed = (*y * AUTHORITY_DRIVE).tanh() / norm;
                    *y = soft_ceiling(echo.process(squeezed));
                }
            }
            Voice::Robot => {
                let step = ROBOT_HZ / SAMPLE_RATE as f32;
                for (x, y) in input.iter().zip(output.iter_mut()) {
                    let carrier = (2.0 * PI * self.phase).sin();
                    *y = x * (ROBOT_DRY + (1.0 - ROBOT_DRY) * carrier);
                    self.phase = (self.phase + step) % 1.0;
                }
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
