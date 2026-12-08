//! When should this client play a recording cue? Pure decision logic, no audio.
//!
//! The rules come from RECORDING-AND-SUMMARIES.md ("Consent cue"):
//!
//! - Every **live** status change plays its cue (started, paused, resumed, stopped).
//! - A client that **joins** while a recording is in progress hears the start cue **before its
//!   own audio is captured** (`gate_capture`).
//! - A client that merely **reconnects** after a network blip does not hear it again, as long as
//!   it acknowledged that same recording recently (the acknowledgement expires).
//! - Recording state is server truth: a snapshot only ever tells us the *current* status; it must
//!   not replay the transitions we missed.

use std::time::{Duration, SystemTime};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RecordingStatus {
    Started,
    InProgress,
    Paused,
    Resumed,
    Stopped,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Cue {
    Start,
    Pause,
    Resume,
    Stop,
    /// "Still there?": the app is about to take this player Offline (0.8.1). Not a recording cue.
    StillThere,
}

/// Where the status came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Source {
    /// A transition that just happened while we were connected.
    Live,
    /// The current state delivered on (re)connect.
    Snapshot,
}

/// "This client has already heard the start cue for this recording."
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Acknowledgement {
    pub recording_id: String,
    pub at: SystemTime,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Decision {
    pub cue: Option<Cue>,
    /// Do not capture this client's audio until the cue has finished playing.
    pub gate_capture: bool,
    /// The start cue was (or will be) played for this recording; remember it.
    pub acknowledge: bool,
}

const NOTHING: Decision = Decision {
    cue: None,
    gate_capture: false,
    acknowledge: false,
};

pub fn decide(
    status: RecordingStatus,
    source: Source,
    recording_id: &str,
    acknowledgement: Option<&Acknowledgement>,
    now: SystemTime,
    ack_ttl: Duration,
) -> Decision {
    let acknowledged = acknowledgement.is_some_and(|ack| {
        ack.recording_id == recording_id
            && now
                .duration_since(ack.at)
                .map(|age| age <= ack_ttl)
                .unwrap_or(true)
    });

    match (source, status) {
        (Source::Live, RecordingStatus::Started) => Decision {
            cue: Some(Cue::Start),
            gate_capture: true,
            acknowledge: true,
        },
        (Source::Live, RecordingStatus::Paused) => cue_only(Cue::Pause),
        (Source::Live, RecordingStatus::Resumed) => cue_only(Cue::Resume),
        (Source::Live, RecordingStatus::Stopped) => cue_only(Cue::Stop),

        // Joining (or rejoining) while a recording is running or resumed. Pausing and stopped
        // snapshots show the indicator only: nothing is being captured, so there is nothing to
        // consent to yet — the live `Resumed` event will carry the cue when recording restarts.
        (
            Source::Snapshot,
            RecordingStatus::Started | RecordingStatus::InProgress | RecordingStatus::Resumed,
        ) if !acknowledged => Decision {
            cue: Some(Cue::Start),
            gate_capture: true,
            acknowledge: true,
        },

        // Live `InProgress` is a status echo, not a transition; snapshots we've acknowledged,
        // and paused/stopped snapshots, play nothing.
        _ => NOTHING,
    }
}

fn cue_only(cue: Cue) -> Decision {
    Decision {
        cue: Some(cue),
        gate_capture: false,
        acknowledge: false,
    }
}

#[cfg(test)]
#[path = "../../test/cue/policy.rs"]
mod tests;
