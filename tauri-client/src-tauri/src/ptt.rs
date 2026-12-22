//! Push-to-talk: what one press and one release do to the player's mute.
//!
//! Letting go puts back what the press found, so brushing the key never mutes a player whose mic was open. A held
//! key repeats its "pressed" (about thirty a second on Wayland); only the first counts.

use std::sync::{Mutex, MutexGuard};

/// `None` while the key is up; while it is down, whether letting go should mute again.
#[derive(Debug, Default)]
pub struct Ptt(Mutex<Option<bool>>);

impl Ptt {
    /// The key went down. Returns the new mute when it changes.
    pub fn press(&self, user_muted: bool) -> Option<bool> {
        let mut held = self.held();
        if held.is_some() {
            return None;
        }
        *held = Some(user_muted);
        user_muted.then_some(false)
    }

    /// The key came up, or its release can no longer arrive.
    pub fn release(&self) -> Option<bool> {
        self.held().take().filter(|re_mute| *re_mute).map(|_| true)
    }

    /// The button, the tray, the DM or a status change set the mute during a hold: that choice stays.
    pub fn overridden(&self) {
        if let Some(re_mute) = self.held().as_mut() {
            *re_mute = false;
        }
    }

    fn held(&self) -> MutexGuard<'_, Option<bool>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

#[cfg(test)]
#[path = "../test/ptt.rs"]
mod tests;
