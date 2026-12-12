//! Turns what the server says into what the app does: plays the consent cue, holds the capture
//! gate, acknowledges, and keeps the indicator true. Generic over a [`Platform`] so every rule is
//! tested without a window, a speaker or a socket; `session.rs` supplies the real one.

use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

use crate::status::Status;
use rust_livekit::cue::policy::Cue;
use rust_sync::{audio_state_frame, recording_ack_frame, SyncEvent};

use crate::recording::{Command, Coordinator, Indicator};

pub type BoxFuture<T> = Pin<Box<dyn Future<Output = T> + Send>>;

/// Why the app stopped following the server.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SignedOut {
    /// The session was revoked or expired: send the player back to sign in.
    Revoked,
    /// The server needs a newer app; retrying cannot help.
    IncompatibleServer,
}

/// The side effects the shell needs. All fire-and-forget except the cue, which reports whether it
/// was actually heard.
pub trait Platform: Send + Sync + 'static {
    /// Plays a cue locally and resolves when it has finished. `false` means it could not be
    /// played (no speakers): the gate opens anyway but nothing is acknowledged.
    fn play_cue(&self, cue: Cue) -> BoxFuture<bool>;
    fn send_frame(&self, frame: String);
    /// Hold (`true`) or release the capture gate.
    fn set_capture_gate(&self, held: bool);
    fn set_indicator(&self, campaign_id: &str, indicator: Indicator);
    fn connection_changed(&self, connected: bool);
    fn signed_out(&self, reason: SignedOut);
}

pub struct Shell<P: Platform> {
    coordinator: Coordinator,
    platform: Arc<P>,
    campaign_id: String,
    /// What to re-announce to the server on every (re)connect: (in voice, muted). Shared so the
    /// mute button and hotkeys can update it without waiting for a cue to finish playing.
    voice: Arc<Mutex<(bool, bool, Status)>>,
}

impl<P: Platform> Shell<P> {
    pub fn new(platform: Arc<P>, campaign_id: impl Into<String>) -> Self {
        Self {
            coordinator: Coordinator::new(),
            platform,
            campaign_id: campaign_id.into(),
            voice: Arc::new(Mutex::new((false, true, Status::Offline))),
        }
    }

    pub fn voice_handle(&self) -> Arc<Mutex<(bool, bool, Status)>> {
        Arc::clone(&self.voice)
    }

    #[cfg(test)]
    pub fn capture_allowed(&self) -> bool {
        self.coordinator.capture_allowed()
    }

    pub async fn handle(&mut self, event: SyncEvent, now: SystemTime) {
        match event {
            SyncEvent::Connected => {
                self.platform.connection_changed(true);
                // The server forgets this on reconnect, so say it again.
                let (in_voice, muted, status) =
                    *self.voice.lock().unwrap_or_else(|e| e.into_inner());
                self.platform.send_frame(audio_state_frame(
                    &self.campaign_id,
                    in_voice,
                    muted,
                    status.as_str(),
                ));
            }
            SyncEvent::Disconnected => self.platform.connection_changed(false),
            SyncEvent::Revoked => self.sign_out(SignedOut::Revoked).await,
            SyncEvent::IncompatibleServer => self.sign_out(SignedOut::IncompatibleServer).await,
            SyncEvent::Server(server_event) => {
                let commands = self.coordinator.on_server_event(&server_event, now);
                self.execute(commands).await;
            }
        }
    }

    async fn sign_out(&mut self, reason: SignedOut) {
        let commands = self.coordinator.reset();
        self.execute(commands).await;
        self.platform.connection_changed(false);
        self.platform.signed_out(reason);
    }

    /// Runs commands in two phases so the consent rules hold: first everything that is not a cue
    /// (the capture gate **closes before** a start cue plays, the indicator is correct before any
    /// sound), then the cues, one at a time, each feeding its outcome back to the coordinator.
    async fn execute(&mut self, commands: Vec<Command>) {
        let mut queue = commands;
        while !queue.is_empty() {
            let mut cues = Vec::new();
            for command in queue.drain(..) {
                match command {
                    Command::PlayCue(cue) => cues.push(cue),
                    Command::GateCapture(held) => self.platform.set_capture_gate(held),
                    Command::SendAck {
                        campaign_id,
                        recording_id,
                    } => self
                        .platform
                        .send_frame(recording_ack_frame(&campaign_id, &recording_id)),
                    Command::SetIndicator {
                        campaign_id,
                        indicator,
                    } => self.platform.set_indicator(&campaign_id, indicator),
                }
            }
            for cue in cues {
                let heard = self.platform.play_cue(cue).await;
                // Only a pending start cue produces follow-up commands (ack + open the gate);
                // for a stop or pause cue these return nothing.
                queue.extend(if heard {
                    self.coordinator.cue_finished()
                } else {
                    self.coordinator.cue_failed()
                });
            }
        }
    }
}

#[cfg(test)]
#[path = "../test/shell.rs"]
mod tests;
