//! The player's hotkeys: what each action is bound to, and how that is written down.
//!
//! Pure, apart from [`load`] and [`save`]. The same bindings feed the global-shortcut plugin, the Wayland portal
//! and the Settings tab, so a key is parsed and printed in exactly one place.

use std::fmt;
use std::path::Path;

use serde_json::{Map, Value};

const FILE: &str = "hotkeys.json";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum KeyAction {
    PushToTalk,
    ToggleMute,
    TogglePanel,
    EndAside,
    OpenRecall,
    OpenHelp,
    HangUp,
}

impl KeyAction {
    /// In the order the Settings tab lists them, and in which a clash in the file is settled.
    pub const ALL: [Self; 7] = [
        Self::PushToTalk,
        Self::ToggleMute,
        Self::TogglePanel,
        Self::EndAside,
        Self::OpenRecall,
        Self::OpenHelp,
        Self::HangUp,
    ];

    /// The name in the file, in the panels and as the portal's shortcut id.
    pub fn id(self) -> &'static str {
        match self {
            Self::PushToTalk => "push-to-talk",
            Self::ToggleMute => "toggle-mute",
            Self::TogglePanel => "toggle-panel",
            Self::EndAside => "end-aside",
            Self::OpenRecall => "open-recall",
            Self::OpenHelp => "open-help",
            Self::HangUp => "hang-up",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|a| a.id() == id)
    }

    pub fn description(self) -> &'static str {
        match self {
            Self::PushToTalk => "Push to talk (hold)",
            Self::ToggleMute => "Mute or unmute",
            Self::TogglePanel => "Show or hide the window",
            Self::EndAside => "End an aside",
            Self::OpenRecall => "Open Recall",
            Self::OpenHelp => "Open Help",
            Self::HangUp => "Hang Up and close the window",
        }
    }

    fn default_chord(self) -> Chord {
        let (alt, shift, key) = match self {
            Self::PushToTalk => (true, false, "V"),
            Self::ToggleMute => (false, true, "M"),
            Self::TogglePanel => (false, true, "P"),
            Self::EndAside => (false, true, "E"),
            Self::OpenRecall => (false, true, "R"),
            Self::OpenHelp => (false, true, "H"),
            Self::HangUp => (false, true, "Q"),
        };
        Chord {
            ctrl: true,
            alt,
            shift,
            super_key: false,
            key: key.to_string(),
        }
    }

    fn index(self) -> usize {
        self as usize
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum KeyError {
    Unknown,
    NeedsModifier,
    Clash(KeyAction),
}

impl KeyError {
    pub fn message(&self) -> String {
        match self {
            Self::Unknown => "That key can't be used. Try a letter, a number or a function key.".into(),
            Self::NeedsModifier => {
                "Add Ctrl, Alt or the Super key, or use a function key, so ordinary typing is left alone."
                    .into()
            }
            Self::Clash(other) => format!("Already used by \"{}\".", other.description()),
        }
    }
}

/// One key with its modifiers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Chord {
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
    pub super_key: bool,
    pub key: String,
}

/// The canonical name of an allowed key, however it was capitalised.
fn key_name(raw: &str) -> Option<String> {
    let upper = raw.to_ascii_uppercase();
    let mut chars = upper.chars();
    if let (Some(c), None) = (chars.next(), chars.next()) {
        return c.is_ascii_alphanumeric().then_some(upper);
    }
    if let Some(n) = upper.strip_prefix('F').and_then(|n| n.parse::<u8>().ok()) {
        return (1..=24).contains(&n).then(|| format!("F{n}"));
    }
    ["Space", "Insert", "Home", "End", "PageUp", "PageDown"]
        .into_iter()
        .find(|k| k.eq_ignore_ascii_case(raw))
        .map(str::to_string)
}

impl Chord {
    pub fn parse(text: &str) -> Result<Self, KeyError> {
        let mut chord = Chord {
            ctrl: false,
            alt: false,
            shift: false,
            super_key: false,
            key: String::new(),
        };
        for part in text.split('+').map(str::trim) {
            match part.to_ascii_lowercase().as_str() {
                "ctrl" => chord.ctrl = true,
                "alt" => chord.alt = true,
                "shift" => chord.shift = true,
                "super" => chord.super_key = true,
                _ if chord.key.is_empty() => {
                    chord.key = key_name(part).ok_or(KeyError::Unknown)?;
                }
                _ => return Err(KeyError::Unknown),
            }
        }
        if chord.key.is_empty() {
            return Err(KeyError::Unknown);
        }
        let function_key = chord.key.len() > 1 && chord.key.starts_with('F');
        if !(chord.ctrl || chord.alt || chord.super_key || function_key) {
            return Err(KeyError::NeedsModifier);
        }
        Ok(chord)
    }

    /// The trigger as the XDG shortcuts specification writes it (modifiers, then an xkb keysym name).
    pub fn portal_trigger(&self) -> String {
        let key = match self.key.as_str() {
            "Space" => "space".to_string(),
            "PageUp" => "Page_Up".to_string(),
            "PageDown" => "Page_Down".to_string(),
            k if k.len() == 1 => k.to_ascii_lowercase(),
            k => k.to_string(),
        };
        self.joined(["CTRL", "ALT", "SHIFT", "LOGO"], &key)
    }

    fn joined(&self, names: [&str; 4], key: &str) -> String {
        let held = [self.ctrl, self.alt, self.shift, self.super_key];
        let mut parts: Vec<&str> = names
            .into_iter()
            .zip(held)
            .filter_map(|(name, held)| held.then_some(name))
            .collect();
        parts.push(key);
        parts.join("+")
    }
}

impl fmt::Display for Chord {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.joined(["Ctrl", "Alt", "Shift", "Super"], &self.key))
    }
}

/// What the desktop says a shortcut is ("Press <Control><Alt>v") in the app's own words. Anything else is
/// passed through: it is the desktop's description, and better shown than guessed at.
pub fn pretty_trigger(trigger: &str) -> String {
    let Some(mut rest) = trigger.strip_prefix("Press ") else {
        return trigger.to_string();
    };
    let mut chord = Chord {
        ctrl: false,
        alt: false,
        shift: false,
        super_key: false,
        key: String::new(),
    };
    while let Some((modifier, tail)) = rest.strip_prefix('<').and_then(|r| r.split_once('>')) {
        match modifier {
            "Control" | "Ctrl" | "Primary" => chord.ctrl = true,
            "Alt" => chord.alt = true,
            "Shift" => chord.shift = true,
            "Super" | "Mod4" => chord.super_key = true,
            _ => return trigger.to_string(),
        }
        rest = tail;
    }
    chord.key = match rest {
        "space" => "Space".to_string(),
        "Page_Up" => "PageUp".to_string(),
        "Page_Down" => "PageDown".to_string(),
        k if k.len() == 1 => k.to_ascii_uppercase(),
        k => k.to_string(),
    };
    chord.to_string()
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Bindings([Option<Chord>; KeyAction::ALL.len()]);

impl Bindings {
    pub fn defaults() -> Self {
        Self(KeyAction::ALL.map(|a| Some(a.default_chord())))
    }

    pub fn get(&self, action: KeyAction) -> Option<&Chord> {
        self.0[action.index()].as_ref()
    }

    /// Binds or clears one action. Two actions never share a key.
    pub fn set(&mut self, action: KeyAction, chord: Option<Chord>) -> Result<(), KeyError> {
        if let Some(chord) = &chord {
            if let Some(other) = KeyAction::ALL
                .into_iter()
                .find(|a| *a != action && self.get(*a) == Some(chord))
            {
                return Err(KeyError::Clash(other));
            }
        }
        self.0[action.index()] = chord;
        Ok(())
    }

    /// Reads the file's text. It never fails: an entry that is missing or makes no sense is the default,
    /// `null` is a key the player cleared, and of two the same the first listed keeps it.
    pub fn from_json(text: &str) -> Self {
        let file: Value = serde_json::from_str(text).unwrap_or_default();
        let mut bindings = Self(KeyAction::ALL.map(|action| {
            match file.get(action.id()) {
                Some(Value::Null) => None,
                Some(value) => value
                    .as_str()
                    .and_then(|s| Chord::parse(s).ok())
                    .or_else(|| Some(action.default_chord())),
                None => Some(action.default_chord()),
            }
        }));
        for later in 1..bindings.0.len() {
            if bindings.0[later].is_some() && bindings.0[..later].contains(&bindings.0[later]) {
                bindings.0[later] = None;
            }
        }
        bindings
    }

    pub fn to_json(&self) -> String {
        let map: Map<String, Value> = KeyAction::ALL
            .into_iter()
            .map(|a| {
                let key = self.get(a).map(|c| Value::String(c.to_string()));
                (a.id().to_string(), key.unwrap_or(Value::Null))
            })
            .collect();
        Value::Object(map).to_string()
    }
}

pub fn load(dir: &Path) -> Bindings {
    std::fs::read_to_string(dir.join(FILE))
        .map(|text| Bindings::from_json(&text))
        .unwrap_or_else(|_| Bindings::defaults())
}

pub fn save(dir: &Path, bindings: &Bindings) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    std::fs::write(dir.join(FILE), bindings.to_json())
}

#[cfg(test)]
#[path = "../test/keys.rs"]
mod tests;
