//! The soundboard's mixer: pure sample arithmetic, no device, so it is fully unit-tested.
//!
//! Every voice is a decoded mono clip already at the output rate. A voice plays once or loops until
//! stopped; the master gain (the DM's table volume times this player's own gain) is applied last.

use std::sync::Arc;

struct Voice {
    id: String,
    clip: Arc<Vec<f32>>,
    position: usize,
    looping: bool,
    gain: f32,
    /// Started by a scene layer rather than a stinger button, so the scene level applies to it.
    scene: bool,
}

#[derive(Default)]
pub struct Mixer {
    voices: Vec<Voice>,
    master: f32,
    /// The DM's live level for stingers and for scenes, 0 to 1 each; applied to every voice of that kind as it
    /// plays, so moving a slider changes what is already sounding.
    levels: (f32, f32),
}

impl Mixer {
    pub fn new() -> Self {
        Self {
            voices: Vec::new(),
            master: 1.0,
            levels: (1.0, 1.0),
        }
    }

    /// Starts a voice. A second `play` with the same id replaces the first (the server never reuses
    /// an id for a different sound, so this is only a replayed event).
    pub fn play(&mut self, id: &str, clip: Arc<Vec<f32>>, looping: bool, gain: f32) {
        self.play_in(id, clip, looping, gain, false);
    }

    /// As [`Mixer::play`], saying whether a scene layer started it (so the scene level, not the stinger level, applies).
    pub fn play_in(
        &mut self,
        id: &str,
        clip: Arc<Vec<f32>>,
        looping: bool,
        gain: f32,
        scene: bool,
    ) {
        self.voices.retain(|v| v.id != id);
        if clip.is_empty() {
            return;
        }
        self.voices.push(Voice {
            id: id.to_string(),
            clip,
            position: 0,
            looping,
            gain: gain.max(0.0),
            scene,
        });
    }

    pub fn stop(&mut self, id: &str) {
        self.voices.retain(|v| v.id != id);
    }

    pub fn stop_all(&mut self) {
        self.voices.clear();
    }

    /// 0 = silent, 1 = as recorded, up to 2 (the DM may boost one player).
    pub fn set_master(&mut self, master: f32) {
        self.master = master.clamp(0.0, 2.0);
    }

    /// The DM's level for stingers and for scenes (0 to 1 each), applied to sounds already playing too.
    pub fn set_levels(&mut self, stingers: f32, scenes: f32) {
        self.levels = (stingers.clamp(0.0, 1.0), scenes.clamp(0.0, 1.0));
    }

    pub fn is_idle(&self) -> bool {
        self.voices.is_empty()
    }

    pub fn voice_count(&self) -> usize {
        self.voices.len()
    }

    /// Adds the next `out.len()` samples of every voice into `out` (which is overwritten).
    pub fn fill(&mut self, out: &mut [f32]) {
        out.fill(0.0);
        let levels = self.levels;
        for voice in &mut self.voices {
            let level = if voice.scene { levels.1 } else { levels.0 };
            for slot in out.iter_mut() {
                if voice.position >= voice.clip.len() {
                    if voice.looping {
                        voice.position = 0;
                    } else {
                        break;
                    }
                }
                *slot += voice.clip[voice.position] * voice.gain * level;
                voice.position += 1;
            }
        }
        self.voices
            .retain(|v| v.looping || v.position < v.clip.len());
        for slot in out.iter_mut() {
            // Hard-limited rather than wrapped: several loud voices must not produce a crack.
            *slot = (*slot * self.master).clamp(-1.0, 1.0);
        }
    }
}

#[cfg(test)]
#[path = "../../test/sound/mixer.rs"]
mod tests;
