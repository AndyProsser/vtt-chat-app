//! The player's status: Online, Away or Offline. It is a single switch for voice and the microphone:
//! Offline leaves voice, Online joins it, Away keeps the player in the room with the microphone closed
//! (and opens it again on return if it was open before). Chat and the live session are not affected.
//!
//! This file is the pure decision logic, so every rule is testable without a window or a sound card;
//! `status_commands.rs` carries the effects out.

use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};

/// After an automatic Away this long, coming back no longer reopens the microphone: whoever returns may not know it
/// was open, so they unmute by hand (0.8.1).
const MIC_STAYS_CLOSED_AFTER: Duration = Duration::from_secs(30 * 60);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Online,
    Away,
    /// Where every launch starts: the app never joins voice by itself.
    #[default]
    Offline,
}

/// What the caller must do to make the world match a status change.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Effect {
    ConnectVoice,
    DisconnectVoice,
    SetMuted(bool),
}

/// What the machine needs to know about the player right now.
#[derive(Debug, Clone, Copy)]
pub struct Context {
    pub user_muted: bool,
    pub in_voice: bool,
}

#[derive(Debug, Default)]
pub struct StatusModel {
    status: Status,
    /// Away was set by the idle timer or the screen lock, so coming back may undo it by itself.
    automatic_away: bool,
    /// The microphone was open when Away began; it is reopened when the player returns.
    reopen_on_return: bool,
    /// When the automatic Away began, by the wall clock, so time asleep counts.
    away_began: Option<SystemTime>,
}

impl Status {
    /// The word sent to the server and the panels.
    pub fn as_str(self) -> &'static str {
        match self {
            Status::Online => "online",
            Status::Away => "away",
            Status::Offline => "offline",
        }
    }
}

impl StatusModel {
    pub fn status(&self) -> Status {
        self.status
    }

    /// Moves to `target`. `automatic` marks Away chosen by the idle timer or screen lock.
    pub fn set(&mut self, target: Status, ctx: Context, automatic: bool) -> Vec<Effect> {
        let from = self.status;
        if from == target {
            return Vec::new();
        }
        self.status = target;
        self.automatic_away = automatic && target == Status::Away;
        let away_began = self.away_began;
        self.away_began = self.automatic_away.then(SystemTime::now);
        let mut effects = Vec::new();
        match target {
            Status::Offline => {
                self.reopen_on_return = false;
                if ctx.in_voice {
                    effects.push(Effect::DisconnectVoice);
                }
            }
            Status::Online => {
                if !ctx.in_voice {
                    effects.push(Effect::ConnectVoice);
                }
                let too_long = away_began.is_some_and(|at| {
                    at.elapsed()
                        .is_ok_and(|gone| gone >= MIC_STAYS_CLOSED_AFTER)
                });
                if from == Status::Away && self.reopen_on_return && !too_long {
                    effects.push(Effect::SetMuted(false));
                }
                self.reopen_on_return = false;
            }
            Status::Away => {
                if !ctx.in_voice {
                    effects.push(Effect::ConnectVoice);
                }
                if from == Status::Online {
                    self.reopen_on_return = !ctx.user_muted;
                }
                if !ctx.user_muted {
                    effects.push(Effect::SetMuted(true));
                }
            }
        }
        effects
    }

    pub fn automatic_away(&self) -> bool {
        self.automatic_away
    }

    /// Moves the start of an automatic Away back, for tests.
    #[cfg(test)]
    fn away_for(&mut self, gone: Duration) {
        self.away_began = SystemTime::now().checked_sub(gone);
    }

    /// The player is active again (input after idle, screen unlocked): ends an automatic Away only.
    pub fn activity(&mut self, ctx: Context) -> Vec<Effect> {
        if self.status == Status::Away && self.automatic_away {
            self.set(Status::Online, ctx, false)
        } else {
            Vec::new()
        }
    }

    /// The player unmutes by hand. While Away that means they are back; the status becomes Online and the
    /// microphone opens. Returns `None` when the mute should simply be applied as usual.
    pub fn unmute(&mut self) -> Option<Effect> {
        if self.status == Status::Away {
            self.status = Status::Online;
            self.automatic_away = false;
            self.reopen_on_return = false;
            Some(Effect::SetMuted(false))
        } else {
            None
        }
    }
}

/// Whether a push-to-talk hold must be let go **before** this change reads the mute. Going Away remembers
/// whether the mic was open, and one opened only by a held key must not count: it would reopen on return.
pub fn releases_talk(target: Status) -> bool {
    target == Status::Away
}

/// Past this, nobody can be assumed to be at the table still, and rejoining would open a microphone unattended.
const RESTORE_WITHIN: Duration = Duration::from_secs(10 * 60);

/// The status to go back to after the server has been away long enough for voice to give up.
#[derive(Debug, Default)]
pub struct Restore(Option<(Status, SystemTime)>);

impl Restore {
    pub const fn new() -> Self {
        Self(None)
    }

    /// Voice gave up while the player had `status`. Only an outage of the server is made good: a voice problem of the
    /// player's own leaves them to decide.
    pub fn voice_lost(&mut self, status: Status, server_up: bool, now: SystemTime) {
        if !server_up && status != Status::Offline {
            self.0 = Some((status, now));
        }
    }

    /// Forget it: a status was chosen since, or the table it belonged to was left.
    pub fn chose(&mut self) {
        self.0 = None;
    }

    pub fn server_back(&mut self, now: SystemTime) -> Option<Status> {
        let (status, lost) = self.0.take()?;
        now.duration_since(lost)
            .is_ok_and(|gone| gone <= RESTORE_WITHIN)
            .then_some(status)
    }
}

#[cfg(test)]
#[path = "../test/status.rs"]
mod tests;
