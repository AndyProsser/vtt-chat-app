//! When a table lets go of someone who has walked away (0.8.1): the personal timers, the "Hang up" and "Resume
//! recording" offers, and the DM's "End Session". Design:
//! `docs/tracker/specs/2026-12-08-0.8.1-end-of-session-design.md`.
//!
//! This file is the pure decision logic: it is told what happens with a wall-clock time in seconds, and `tick` says
//! what to do about it. `table_watch.rs` feeds it and carries the actions out. Nothing here ever opens a microphone.

use serde::{Deserialize, Serialize};

/// How long a warning counts down.
const WARNING_SECS: u64 = 60;
/// How long after the DM first speaks over a paused recording the "Resume" offer appears.
const RESUME_AFTER_SECS: u64 = 30;
/// How long "Not yet" hides the "Resume" offer.
const NOT_YET_SECS: u64 = 10 * 60;
/// Ticks further apart than this mean the computer slept; that time counts against nobody.
const SLEPT_SECS: u64 = 30;

/// The operator's timings, as the server sends them (`shared/src/lib/tableRules.ts`); 0 turns a rule off.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TableRules {
    pub hangup_banner_seconds: u64,
    pub quiet_after_stop_minutes: u64,
    pub alone_minutes: u64,
    pub quiet_minutes: u64,
    pub away_minutes: u64,
    pub still_there_after_stop_minutes: u64,
    pub still_there_minutes: u64,
}

impl Default for TableRules {
    fn default() -> Self {
        Self {
            hangup_banner_seconds: 30,
            quiet_after_stop_minutes: 10,
            alone_minutes: 5,
            quiet_minutes: 60,
            away_minutes: 30,
            still_there_after_stop_minutes: 120,
            still_there_minutes: 360,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Recording {
    #[default]
    None,
    Capturing,
    Paused,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Reason {
    StillThere,
    QuietAfterStop,
    Alone,
    Quiet,
    Away,
    DmHangUp,
}

/// The order they are tried in: "still there?" first, because talk does not cancel it.
const PERSONAL: [Reason; 5] = [
    Reason::StillThere,
    Reason::QuietAfterStop,
    Reason::Alone,
    Reason::Quiet,
    Reason::Away,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Warning {
    pub reason: Reason,
    /// When the player goes Offline, in the same seconds `tick` is given.
    pub deadline: u64,
}

/// What the panels show.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Notices {
    pub warning: Option<Warning>,
    pub offer_hang_up: bool,
    /// The offer follows a recording, which will now be processed.
    pub after_recording: bool,
    pub offer_resume: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    /// A countdown began.
    Warn(Warning),
    /// The countdown ran out: go Offline.
    HangUp,
    OfferHangUp,
    OfferResume,
}

/// Everything that only means something during one stay in voice.
#[derive(Debug, Default)]
struct Stay {
    joined: u64,
    last_spoke: Option<u64>,
    stayed: Option<u64>,
    stopped: Option<u64>,
    alone_since: Option<u64>,
    away_since: Option<u64>,
    warning: Option<Warning>,
    dm_deadline: Option<u64>,
    offer_hang_up: bool,
    /// Pressed "Stay" on the DM's End Session: not asked again until another recording.
    declined_end: bool,
    resume_spoke: Option<u64>,
    resume_hidden_until: u64,
    offer_resume: bool,
}

#[derive(Debug, Default)]
pub struct IdleRules {
    rules: Option<TableRules>,
    recording: Recording,
    dm: bool,
    others: usize,
    speaking: bool,
    self_speaking: bool,
    away: bool,
    last_tick: Option<u64>,
    stay: Option<Stay>,
}

impl IdleRules {
    /// The server's timings; `None` (an older server) leaves every timer and offer off.
    pub fn set_rules(&mut self, rules: Option<TableRules>) {
        self.rules = rules;
    }

    pub fn set_dm(&mut self, dm: bool) {
        self.dm = dm;
    }

    pub fn set_in_voice(&mut self, in_voice: bool, now: u64) {
        if !in_voice {
            self.stay = None;
            self.speaking = false;
            self.self_speaking = false;
        } else if self.stay.is_none() {
            self.stay = Some(Stay {
                joined: now,
                alone_since: (self.others == 0).then_some(now),
                away_since: self.away.then_some(now),
                ..Stay::default()
            });
        }
    }

    /// How many other people are in the voice room.
    pub fn set_others(&mut self, others: usize, now: u64) {
        self.others = others;
        if let Some(stay) = self.stay.as_mut() {
            if others > 0 {
                stay.alone_since = None;
            } else {
                stay.alone_since.get_or_insert(now);
            }
        }
    }

    /// Whether anyone at all is speaking.
    pub fn set_speaking(&mut self, speaking: bool, now: u64) {
        // The end of an utterance is speech too.
        if speaking || self.speaking {
            if let Some(stay) = self.stay.as_mut() {
                stay.last_spoke = Some(now);
            }
        }
        self.speaking = speaking;
    }

    /// Whether this player is speaking.
    pub fn set_self_speaking(&mut self, speaking: bool, now: u64) {
        self.self_speaking = speaking;
        if speaking && self.recording == Recording::Paused {
            if let Some(stay) = self.stay.as_mut() {
                stay.resume_spoke.get_or_insert(now);
            }
        }
    }

    pub fn set_recording(&mut self, recording: Recording, now: u64) {
        let from = self.recording;
        if from == recording {
            return;
        }
        self.recording = recording;
        let Some(stay) = self.stay.as_mut() else {
            return;
        };
        stay.resume_spoke = None;
        stay.resume_hidden_until = 0;
        stay.offer_resume = false;
        if recording == Recording::None {
            stay.stopped = Some(now);
        } else if from == Recording::None {
            // A recording starting cancels every countdown: someone is clearly there.
            stay.stopped = None;
            stay.warning = None;
            stay.dm_deadline = None;
            stay.offer_hang_up = false;
            stay.declined_end = false;
        }
    }

    pub fn set_automatic_away(&mut self, away: bool, now: u64) {
        self.away = away;
        if let Some(stay) = self.stay.as_mut() {
            if away {
                stay.away_since.get_or_insert(now);
            } else {
                stay.away_since = None;
            }
        }
    }

    /// "Stay connected": ends the countdown and restarts every count. After the DM's End Session the "Hang up"
    /// offer remains.
    pub fn stay(&mut self, now: u64) {
        if let Some(stay) = self.stay.as_mut() {
            stay.stayed = Some(now);
            if stay.dm_deadline.is_some() {
                stay.declined_end = true;
                stay.offer_hang_up = true;
            }
            stay.warning = None;
            stay.dm_deadline = None;
        }
    }

    /// The DM pressed "End Session". Their own app hangs them up at once, so it is not counted down here.
    pub fn dm_hang_up(&mut self, seconds: u64, now: u64) {
        if self.dm {
            return;
        }
        if let Some(stay) = self.stay.as_mut().filter(|s| !s.declined_end) {
            stay.dm_deadline = Some(now + seconds);
        }
    }

    pub fn dismiss_resume(&mut self, now: u64) {
        if let Some(stay) = self.stay.as_mut() {
            stay.offer_resume = false;
            stay.resume_hidden_until = now + NOT_YET_SECS;
        }
    }

    /// A recording has stopped during this stay in voice, and none has started since.
    pub fn recording_stopped(&self) -> bool {
        self.stay.as_ref().is_some_and(|s| s.stopped.is_some())
    }

    pub fn notices(&self) -> Notices {
        self.stay
            .as_ref()
            .map_or_else(Notices::default, |s| Notices {
                warning: s.warning,
                offer_hang_up: s.offer_hang_up,
                after_recording: s.offer_hang_up && s.stopped.is_some(),
                offer_resume: s.offer_resume,
            })
    }

    pub fn tick(&mut self, now: u64) -> Vec<Action> {
        let slept = self
            .last_tick
            .map(|last| now.saturating_sub(last))
            .filter(|gap| *gap > SLEPT_SECS);
        self.last_tick = Some(now);

        let mut actions = Vec::new();
        if let Some(gap) = slept {
            self.skip(gap, now);
        }
        if self.speaking {
            self.set_speaking(true, now);
        }

        let Some(rules) = self.rules else {
            return actions;
        };
        let (recording, dm) = (self.recording, self.dm);
        let Some(stay) = self.stay.as_mut() else {
            return actions;
        };

        if let Some(warning) = stay.warning {
            let holds = warning.reason == Reason::DmHangUp
                || (recording == Recording::None && due(stay, &rules, warning.reason, now));
            if !holds {
                stay.warning = None;
            } else if now >= warning.deadline {
                self.stay = None;
                actions.push(Action::HangUp);
                return actions;
            }
        }
        let next = match stay.dm_deadline {
            Some(deadline) if stay.warning.is_none_or(|w| w.reason != Reason::DmHangUp) => {
                Some(Warning {
                    reason: Reason::DmHangUp,
                    deadline,
                })
            }
            _ if stay.warning.is_none() && recording == Recording::None => PERSONAL
                .into_iter()
                .find(|reason| due(stay, &rules, *reason, now))
                .map(|reason| Warning {
                    reason,
                    deadline: now + WARNING_SECS,
                }),
            _ => None,
        };
        if let Some(warning) = next {
            stay.warning = Some(warning);
            actions.push(Action::Warn(warning));
        }

        let banner = rules.hangup_banner_seconds;
        if !stay.offer_hang_up
            && recording == Recording::None
            && banner > 0
            && stay.stopped.is_some_and(|at| now >= at + banner)
        {
            stay.offer_hang_up = true;
            actions.push(Action::OfferHangUp);
        }
        if !stay.offer_resume
            && dm
            && recording == Recording::Paused
            && now >= stay.resume_hidden_until
            && stay
                .resume_spoke
                .is_some_and(|at| now >= at + RESUME_AFTER_SECS)
        {
            stay.offer_resume = true;
            actions.push(Action::OfferResume);
        }
        actions
    }

    /// The computer slept for `gap` seconds: move every count forward, so that time is not held against anyone.
    /// A countdown that was running starts over.
    fn skip(&mut self, gap: u64, now: u64) {
        let Some(stay) = self.stay.as_mut() else {
            return;
        };
        let later = |at: u64| (at + gap).min(now);
        stay.joined = later(stay.joined);
        for at in [
            &mut stay.last_spoke,
            &mut stay.stayed,
            &mut stay.stopped,
            &mut stay.alone_since,
            &mut stay.away_since,
            &mut stay.resume_spoke,
        ]
        .into_iter()
        .flatten()
        {
            *at = later(*at);
        }
        if let Some(warning) = stay.warning.as_mut() {
            warning.deadline = now + WARNING_SECS;
        }
        if let Some(deadline) = stay.dm_deadline.as_mut() {
            *deadline = now + WARNING_SECS;
        }
    }
}

/// Whether a personal rule's time is up. What cancels each rule is what moves its starting point.
fn due(stay: &Stay, rules: &TableRules, reason: Reason, now: u64) -> bool {
    let stayed = stay.stayed.unwrap_or(0);
    let spoke = stay.last_spoke.unwrap_or(0);
    let (since, minutes) = match reason {
        Reason::StillThere => match stay.stopped {
            Some(stopped) => (
                Some(stopped.max(stayed).max(stay.joined)),
                rules.still_there_after_stop_minutes,
            ),
            None => (Some(stay.joined.max(stayed)), rules.still_there_minutes),
        },
        Reason::QuietAfterStop => (
            stay.stopped
                .map(|at| at.max(spoke).max(stayed).max(stay.joined)),
            rules.quiet_after_stop_minutes,
        ),
        Reason::Alone => (
            stay.alone_since.map(|at| at.max(stayed)),
            rules.alone_minutes,
        ),
        Reason::Quiet => (
            Some(
                stay.joined
                    .max(spoke)
                    .max(stayed)
                    .max(stay.stopped.unwrap_or(0)),
            ),
            rules.quiet_minutes,
        ),
        Reason::Away => (stay.away_since.map(|at| at.max(stayed)), rules.away_minutes),
        Reason::DmHangUp => return false,
    };
    minutes > 0 && since.is_some_and(|at| now.saturating_sub(at) >= minutes * 60)
}

#[cfg(test)]
#[path = "../test/idle_rules.rs"]
mod tests;
