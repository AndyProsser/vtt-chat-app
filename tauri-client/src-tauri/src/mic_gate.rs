//! Whether the microphone is open: the player's own mute **and** the consent gate.
//!
//! Two independent things can close the mic. The player's mute is theirs to flip any time. The
//! consent gate is the app's: while a start cue is playing for a recording in progress, this
//! player's audio must not be captured (CLAUDE.md §8.4), whatever their mute button says. Audio
//! flows only if neither holds it closed, and releasing one must never open the other.

use std::sync::atomic::{AtomicBool, Ordering};

/// The one rule: closed if either side wants it closed.
pub fn effective_mute(user_muted: bool, gate_held: bool) -> bool {
    user_muted || gate_held
}

/// Both inputs, shared between the hotkey/button path and the consent coordinator.
#[derive(Debug)]
pub struct MicGate {
    user_muted: AtomicBool,
    gate_held: AtomicBool,
    /// The DM asked this player to mute, and they have not unmuted since (the notice shows while this holds).
    requested: AtomicBool,
}

impl Default for MicGate {
    /// The app starts muted (CLAUDE.md §8.1: capture device released) with the gate open.
    fn default() -> Self {
        Self {
            user_muted: AtomicBool::new(true),
            gate_held: AtomicBool::new(false),
            requested: AtomicBool::new(false),
        }
    }
}

impl MicGate {
    /// Records the player's mute choice and returns whether the mic should now be closed.
    pub fn set_user_muted(&self, muted: bool) -> bool {
        self.user_muted.store(muted, Ordering::SeqCst);
        if !muted {
            // Unmuting, by the player's own hand, ends the request: the DM can ask, never hold the mic shut.
            self.requested.store(false, Ordering::SeqCst);
        }
        self.effective()
    }

    /// Records the consent gate and returns whether the mic should now be closed.
    pub fn set_gate(&self, held: bool) -> bool {
        self.gate_held.store(held, Ordering::SeqCst);
        self.effective()
    }

    /// The DM's request arrived. Returns whether it closed an open mic (so the player is told); a mic that
    /// was already muted is left alone and shows no notice.
    pub fn note_request(&self) -> bool {
        if self.user_muted() {
            return false;
        }
        self.requested.store(true, Ordering::SeqCst);
        true
    }

    pub fn requested(&self) -> bool {
        self.requested.load(Ordering::SeqCst)
    }

    pub fn user_muted(&self) -> bool {
        self.user_muted.load(Ordering::SeqCst)
    }

    pub fn gate_held(&self) -> bool {
        self.gate_held.load(Ordering::SeqCst)
    }

    pub fn effective(&self) -> bool {
        effective_mute(self.user_muted(), self.gate_held())
    }
}

#[cfg(test)]
#[path = "../test/mic_gate.rs"]
mod tests;
