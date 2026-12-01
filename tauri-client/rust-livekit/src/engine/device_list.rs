//! Which devices the settings screen offers. On Linux, cpal's ALSA host reports every PCM the sound
//! system defines: raw `hw:` and `plughw:` nodes, `surround51`, `iec958`, `dmix`, `null` and dozens of
//! others, many sharing one description ("HDA Intel PCH") and none of them something a person picks
//! a headset from. Only the ones that mean something are kept: the system default, the sound servers
//! (PipeWire, PulseAudio) and a card's own `sysdefault:` entry. Other platforms already list real
//! devices and are left alone.

use crate::devices::DeviceEntry;

/// One device as the host reports it: `key` is what identifies it (the PCM id on ALSA, the name elsewhere).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawDevice {
    pub key: String,
    pub name: String,
}

/// Whether an ALSA PCM id is one worth offering.
fn is_useful_pcm(key: &str) -> bool {
    matches!(key, "default" | "pipewire" | "pulse") || key.starts_with("sysdefault:")
}

fn label(device: &RawDevice) -> String {
    match device.key.as_str() {
        "default" => "System default".to_string(),
        "pipewire" => "PipeWire".to_string(),
        "pulse" => "PulseAudio".to_string(),
        _ => device.name.clone(),
    }
}

/// The list to show. `alsa` says the keys are ALSA PCM ids; without it the devices pass through.
/// Two entries that would read the same get their id added, so they can be told apart. If filtering
/// would leave nothing (an unusual setup), the full list is shown rather than an empty one.
pub fn curate(raw: Vec<RawDevice>, alsa: bool) -> Vec<DeviceEntry> {
    let kept: Vec<&RawDevice> = if alsa {
        raw.iter().filter(|d| is_useful_pcm(&d.key)).collect()
    } else {
        raw.iter().collect()
    };
    let chosen: Vec<&RawDevice> = if kept.is_empty() {
        raw.iter().collect()
    } else {
        kept
    };
    let mut entries: Vec<DeviceEntry> = Vec::new();
    for device in chosen {
        if entries.iter().any(|e| e.id == device.key) {
            continue;
        }
        let name = label(device);
        let taken = entries.iter().any(|e| e.name == name);
        entries.push(DeviceEntry {
            id: device.key.clone(),
            name: if taken {
                format!("{name} ({})", device.key)
            } else {
                name
            },
        });
    }
    entries
}

#[cfg(test)]
#[path = "../../test/engine/device_list.rs"]
mod tests;
