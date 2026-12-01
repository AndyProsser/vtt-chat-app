//! Which microphone path is live. Pure, so the rules that matter (a muted mic opens nothing; an
//! effect voice never has both paths open) are tested rather than hoped for.

use super::Voice;

/// What should be running for a given mute state and voice.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Plan {
    /// WebRTC's own capture (echo cancellation, noise suppression) and its "microphone" track.
    pub platform_mic: bool,
    /// Our capture + effect and the "voice-fx" track.
    pub fx_mic: bool,
}

pub fn plan(muted: bool, voice: Voice) -> Plan {
    if muted {
        // Mute releases the capture device, whichever path was in use (CLAUDE.md §8.1).
        return Plan {
            platform_mic: false,
            fx_mic: false,
        };
    }
    // The platform's capture (echo cancellation and all) serves a voice with no effect; the rest need our own.
    if voice.uses_effect_path() {
        Plan {
            platform_mic: false,
            fx_mic: true,
        }
    } else {
        Plan {
            platform_mic: true,
            fx_mic: false,
        }
    }
}

#[cfg(test)]
#[path = "../../test/voice_fx/plan.rs"]
mod tests;
