//! The voice catalogue: every character voice and every tone preset, as data.
//!
//! The numbers live in `voices.json` (embedded in the build with `include_str!`), not in `match` arms, so a voice
//! is tuned by editing one table and the panels learn the list from the app instead of keeping a copy. The DSP
//! code that runs a voice (`voice_fx`, `engine::voice_tone`) is unchanged; this module only says what to run.
//!
//! The file is parsed and validated once, on first use. A bad file fails `catalog_is_valid` in the tests, and would
//! panic at the first use rather than play something wrong. A character voice is a **chain of stages** applied in
//! the order listed: at most one `pitch` (first), at most one `layer` (a second, lower voice mixed under it, right
//! after the pitch), then any per-sample stages (`ring`, `growl`, `drive`, `wobble`, `low_pass`, `echo`,
//! `ceiling`). docs/architecture/DM-VOICE-EFFECT.md, docs/architecture/AUDIO-MIXER.md.

use std::sync::OnceLock;

use serde::{Deserialize, Serialize};

const SOURCE: &str = include_str!("../voices.json");

/// The parsed, validated catalogue.
pub fn catalog() -> &'static Catalog {
    static CATALOG: OnceLock<Catalog> = OnceLock::new();
    CATALOG.get_or_init(|| {
        let catalog: Catalog = serde_json::from_str(SOURCE).expect("voices.json is not valid");
        if let Err(problem) = catalog.validate() {
            panic!("voices.json: {problem}");
        }
        catalog
    })
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Catalog {
    /// The DM's character voices. The first is `normal` (no effect).
    pub characters: Vec<CharacterDef>,
    /// The tone presets. The first is `off`.
    pub tones: Vec<ToneDef>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CharacterDef {
    pub name: String,
    pub label: String,
    /// A lucide icon name; the panels map it to a glyph.
    pub icon: String,
    pub tip: String,
    /// Whether this voice runs through our own capture path (and so without echo cancellation).
    pub effect: bool,
    pub stages: Vec<Stage>,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum Stage {
    /// Shifts the voice by `ratio` (below 1 is lower), over a window of `window` samples.
    Pitch {
        ratio: f32,
        window: usize,
    },
    /// A second pitch-shifted copy mixed under the first: `main_gain` of the voice plus `gain` of the copy.
    Layer {
        ratio: f32,
        window: usize,
        main_gain: f32,
        gain: f32,
    },
    /// Multiplies the voice by a slow rumble of `hz`, `depth` deep.
    Growl {
        hz: f32,
        depth: f32,
    },
    /// Pushes the voice into a soft clipper, `amount` hard.
    Drive {
        amount: f32,
    },
    Echo {
        ms: f32,
        feedback: f32,
        mix: f32,
    },
    Wobble {
        rate_hz: f32,
        base_ms: f32,
        depth_ms: f32,
    },
    LowPass {
        hz: f32,
    },
    /// A ring modulator at `hz`; `dry` is how much of the plain voice stays in.
    Ring {
        hz: f32,
        dry: f32,
    },
    /// A gentle ceiling so nothing can pass full scale.
    Ceiling,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ToneDef {
    pub name: String,
    pub label: String,
    pub hint: String,
    /// The preset a new install starts with. Exactly one tone has it.
    #[serde(default)]
    pub default: bool,
    pub bands: Vec<Band>,
    #[serde(default)]
    pub compressor: Option<Compression>,
}

/// One equaliser band.
#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum Band {
    LowShelf { hz: f32, db: f32 },
    HighShelf { hz: f32, db: f32 },
    Peak { hz: f32, db: f32, q: f32 },
}

/// Above `threshold_db` the level rises by 1 dB for every `ratio` dB in; `makeup_db` is added after.
#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Compression {
    pub threshold_db: f32,
    pub ratio: f32,
    pub makeup_db: f32,
}

/// What the panels need to list voices and presets: names, labels, icons and tips, no numbers.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct PanelCatalog {
    pub characters: Vec<PanelCharacter>,
    pub tones: Vec<PanelTone>,
    /// The tone preset a new install starts with.
    #[serde(rename = "defaultTone")]
    pub default_tone: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct PanelCharacter {
    pub name: String,
    pub label: String,
    pub icon: String,
    pub tip: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct PanelTone {
    pub name: String,
    pub label: String,
    pub hint: String,
}

impl Catalog {
    pub fn panel(&self) -> PanelCatalog {
        PanelCatalog {
            characters: self
                .characters
                .iter()
                .map(|c| PanelCharacter {
                    name: c.name.clone(),
                    label: c.label.clone(),
                    icon: c.icon.clone(),
                    tip: c.tip.clone(),
                })
                .collect(),
            tones: self
                .tones
                .iter()
                .map(|t| PanelTone {
                    name: t.name.clone(),
                    label: t.label.clone(),
                    hint: t.hint.clone(),
                })
                .collect(),
            default_tone: self.tones[self.default_tone_index()].name.clone(),
        }
    }

    pub fn default_tone_index(&self) -> usize {
        self.tones.iter().position(|t| t.default).unwrap_or(0)
    }

    /// Everything that would make a voice play wrongly or crash a stage, found before it is used.
    pub fn validate(&self) -> Result<(), String> {
        let first = self.characters.first().ok_or("no characters")?;
        if first.name != "normal" || first.effect || !first.stages.is_empty() {
            return Err(
                "the first character must be `normal`, with no effect and no stages".into(),
            );
        }
        unique(self.characters.iter().map(|c| c.name.as_str()), "character")?;
        for c in &self.characters[1..] {
            validate_character(c).map_err(|e| format!("character `{}`: {e}", c.name))?;
        }
        let off = self.tones.first().ok_or("no tones")?;
        if off.name != "off" || !off.bands.is_empty() || off.compressor.is_some() {
            return Err("the first tone must be `off`, with no bands and no compressor".into());
        }
        unique(self.tones.iter().map(|t| t.name.as_str()), "tone")?;
        if self.tones.iter().filter(|t| t.default).count() != 1 {
            return Err("exactly one tone must be the default".into());
        }
        for t in &self.tones {
            validate_tone(t).map_err(|e| format!("tone `{}`: {e}", t.name))?;
        }
        Ok(())
    }
}

fn unique<'a>(names: impl Iterator<Item = &'a str>, what: &str) -> Result<(), String> {
    let mut seen = std::collections::HashSet::new();
    for name in names {
        if name.is_empty() || name != name.to_ascii_lowercase() || !seen.insert(name) {
            return Err(format!(
                "{what} name `{name}` is empty, not lowercase or repeated"
            ));
        }
    }
    Ok(())
}

fn validate_character(c: &CharacterDef) -> Result<(), String> {
    if !c.effect {
        return Err("only `normal` may skip the effect path".into());
    }
    if c.stages.is_empty() {
        return Err("a voice with an effect needs at least one stage".into());
    }
    let mut pitches = 0;
    for (i, stage) in c.stages.iter().enumerate() {
        match *stage {
            Stage::Pitch { ratio, window } => {
                if i != 0 {
                    return Err("`pitch` must be the first stage".into());
                }
                pitches += 1;
                pitch_ok(ratio, window)?;
            }
            Stage::Layer {
                ratio,
                window,
                main_gain,
                gain,
            } => {
                if pitches == 0 || i != 1 {
                    return Err("`layer` must come right after `pitch`".into());
                }
                pitch_ok(ratio, window)?;
                in_range("main_gain", main_gain, 0.0, 2.0)?;
                in_range("gain", gain, 0.0, 2.0)?;
            }
            Stage::Growl { hz, depth } => {
                in_range("growl hz", hz, 0.1, 200.0)?;
                in_range("growl depth", depth, 0.0, 1.0)?;
            }
            Stage::Drive { amount } => in_range("drive amount", amount, 0.1, 20.0)?,
            Stage::Echo { ms, feedback, mix } => {
                in_range("echo ms", ms, 1.0, 1000.0)?;
                in_range("echo feedback", feedback, 0.0, 0.95)?;
                in_range("echo mix", mix, 0.0, 1.0)?;
            }
            Stage::Wobble {
                rate_hz,
                base_ms,
                depth_ms,
            } => {
                in_range("wobble rate_hz", rate_hz, 0.05, 20.0)?;
                in_range("wobble base_ms", base_ms, 1.0, 100.0)?;
                in_range("wobble depth_ms", depth_ms, 0.0, base_ms)?;
            }
            Stage::LowPass { hz } => in_range("low_pass hz", hz, 100.0, 20_000.0)?,
            Stage::Ring { hz, dry } => {
                in_range("ring hz", hz, 1.0, 2_000.0)?;
                in_range("ring dry", dry, 0.0, 1.0)?;
            }
            Stage::Ceiling => {}
        }
    }
    if pitches > 1 {
        return Err("at most one `pitch`".into());
    }
    Ok(())
}

fn pitch_ok(ratio: f32, window: usize) -> Result<(), String> {
    in_range("pitch ratio", ratio, 0.25, 4.0)?;
    if !(64..=8192).contains(&window) {
        return Err(format!("pitch window {window} is outside 64 to 8192"));
    }
    Ok(())
}

fn validate_tone(t: &ToneDef) -> Result<(), String> {
    if t.name != "off" && t.compressor.is_none() {
        return Err("needs a compressor".into());
    }
    for band in &t.bands {
        match *band {
            Band::LowShelf { hz, db } | Band::HighShelf { hz, db } => {
                in_range("band hz", hz, 20.0, 20_000.0)?;
                in_range("band db", db, -24.0, 24.0)?;
            }
            Band::Peak { hz, db, q } => {
                in_range("band hz", hz, 20.0, 20_000.0)?;
                in_range("band db", db, -24.0, 24.0)?;
                in_range("band q", q, 0.1, 20.0)?;
            }
        }
    }
    if let Some(c) = t.compressor {
        in_range("threshold_db", c.threshold_db, -60.0, 0.0)?;
        in_range("ratio", c.ratio, 1.0, 20.0)?;
        in_range("makeup_db", c.makeup_db, 0.0, 24.0)?;
    }
    Ok(())
}

fn in_range(what: &str, value: f32, low: f32, high: f32) -> Result<(), String> {
    if value.is_finite() && (low..=high).contains(&value) {
        Ok(())
    } else {
        Err(format!("{what} {value} is outside {low} to {high}"))
    }
}

#[cfg(test)]
#[path = "../test/catalog.rs"]
mod tests;
