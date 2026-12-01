//! The connection state machine, with no I/O: feed it what happened (opened, a text frame, closed)
//! and it returns what to do. That keeps the rules — authenticate first, resume with the last
//! sequence number, never reconnect after a revocation — unit-testable without a socket.

use std::collections::BTreeMap;

use crate::protocol::{auth_frame, parse_server_frame, resume_frame, ServerEvent};

/// Where we are in one campaign's event stream. The sequence number only means something within
/// its epoch, so they are always kept — and sent — together.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Cursor {
    epoch: String,
    seq: u64,
}

/// The WebSocket close code the backend uses for "not authenticated / session revoked".
pub const CLOSE_UNAUTHORIZED: u16 = 4401;
/// …and for an unsupported protocol version.
pub const CLOSE_BAD_REQUEST: u16 = 4400;

/// What the app layer hears about.
#[derive(Debug, Clone, PartialEq)]
pub enum SyncEvent {
    /// The socket is open and authenticated; subscriptions are being resumed.
    Connected,
    /// The socket is gone. The client will retry unless it was revoked or stopped.
    Disconnected,
    /// The session is no longer valid: stop, and send the user back to sign in.
    Revoked,
    /// The server needs a newer client. Retrying cannot help.
    IncompatibleServer,
    Server(ServerEvent),
}

#[derive(Debug, Clone, PartialEq)]
pub enum Action {
    Send(String),
    Emit(SyncEvent),
    /// Close this socket and connect again (after the backoff).
    Reconnect,
    /// Give up for good.
    Stop,
}

pub struct Session {
    token: String,
    /// Campaigns we follow, and the last replayable event seen in each (`None` = never; ask for a snapshot).
    campaigns: BTreeMap<String, Option<Cursor>>,
    authenticated: bool,
    finished: bool,
    /// The app's wire-protocol integer, sent in the `auth` frame (`None` = say nothing).
    app_protocol: Option<u32>,
}

impl Session {
    pub fn new(token: impl Into<String>) -> Self {
        Self {
            token: token.into(),
            campaigns: BTreeMap::new(),
            authenticated: false,
            finished: false,
            app_protocol: None,
        }
    }

    /// Announces the app's protocol in every `auth` frame so a mismatched server can refuse with `update_required`.
    pub fn with_app_protocol(mut self, protocol: Option<u32>) -> Self {
        self.app_protocol = protocol;
        self
    }

    pub fn is_authenticated(&self) -> bool {
        self.authenticated
    }

    /// The last sequence number seen for a campaign.
    pub fn last_seq(&self, campaign_id: &str) -> Option<u64> {
        self.cursor(campaign_id).map(|cursor| cursor.seq)
    }

    /// The event stream that sequence number belongs to.
    pub fn epoch(&self, campaign_id: &str) -> Option<&str> {
        self.cursor(campaign_id).map(|cursor| cursor.epoch.as_str())
    }

    fn cursor(&self, campaign_id: &str) -> Option<&Cursor> {
        self.campaigns.get(campaign_id).and_then(Option::as_ref)
    }

    /// Starts following a campaign. If already authenticated, the resume goes out now; otherwise it
    /// goes out as soon as authentication succeeds.
    pub fn subscribe(&mut self, campaign_id: &str) -> Vec<Action> {
        if self.campaigns.contains_key(campaign_id) {
            return Vec::new();
        }
        self.campaigns.insert(campaign_id.to_string(), None);
        if self.authenticated {
            vec![Action::Send(resume_frame(campaign_id, None))]
        } else {
            Vec::new()
        }
    }

    pub fn unsubscribe(&mut self, campaign_id: &str) {
        self.campaigns.remove(campaign_id);
    }

    /// A new socket opened: always authenticate first.
    pub fn on_open(&mut self) -> Vec<Action> {
        self.authenticated = false;
        vec![Action::Send(auth_frame(&self.token, self.app_protocol))]
    }

    pub fn on_text(&mut self, raw: &str) -> Vec<Action> {
        let (event, _) = match parse_server_frame(raw) {
            Ok(parsed) => parsed,
            // A frame we can't decode is dropped; a wrong protocol version is fatal.
            Err(crate::protocol::ParseError::Version(_)) => {
                self.finished = true;
                return vec![Action::Emit(SyncEvent::IncompatibleServer), Action::Stop];
            }
            Err(_) => return Vec::new(),
        };

        let mut actions = Vec::new();
        match &event {
            ServerEvent::AuthOk { .. } => {
                self.authenticated = true;
                actions.push(Action::Emit(SyncEvent::Connected));
                // Resume every campaign, telling the server where we left off.
                for (campaign_id, cursor) in &self.campaigns {
                    let cursor = cursor.as_ref().map(|c| (c.epoch.as_str(), c.seq));
                    actions.push(Action::Send(resume_frame(campaign_id, cursor)));
                }
            }
            // The server speaks another protocol than this app: retrying cannot help, so this is final.
            ServerEvent::Error { code, .. } if code == "update_required" => {
                self.finished = true;
                self.authenticated = false;
                return vec![Action::Emit(SyncEvent::IncompatibleServer), Action::Stop];
            }
            ServerEvent::AuthRevoked { .. } => {
                self.finished = true;
                self.authenticated = false;
                actions.push(Action::Emit(SyncEvent::Revoked));
                actions.push(Action::Stop);
                return actions;
            }
            // A snapshot replaces our state wholesale and resets the cursor — including to a
            // *lower* number, which is what a restarted server looks like.
            ServerEvent::Snapshot {
                campaign_id,
                epoch,
                seq,
                ..
            } => {
                // An empty epoch can't be proven later, so it never becomes a cursor.
                if let (Some(slot), false) = (self.campaigns.get_mut(campaign_id), epoch.is_empty())
                {
                    *slot = Some(Cursor {
                        epoch: epoch.clone(),
                        seq: *seq,
                    });
                }
            }
            ServerEvent::Resumed {
                campaign_id,
                epoch,
                seq,
                ..
            } => {
                // An empty epoch can't be proven later, so it never becomes a cursor.
                if let (Some(slot), false) = (self.campaigns.get_mut(campaign_id), epoch.is_empty())
                {
                    *slot = Some(Cursor {
                        epoch: epoch.clone(),
                        seq: *seq,
                    });
                }
            }
            ServerEvent::ChatMessage {
                campaign_id, seq, ..
            } => {
                // Only ever move forward within the stream we know: a replayed older event must not rewind
                // the cursor, and a chat event can't start a cursor (no epoch to pair it with).
                if let Some(Some(cursor)) = self.campaigns.get_mut(campaign_id) {
                    if *seq > cursor.seq {
                        cursor.seq = *seq;
                    }
                }
            }
            _ => {}
        }
        actions.push(Action::Emit(SyncEvent::Server(event)));
        actions
    }

    /// The socket closed. `code` is the WebSocket close code if the server sent one.
    pub fn on_close(&mut self, code: Option<u16>) -> Vec<Action> {
        self.authenticated = false;
        if self.finished {
            return vec![Action::Stop];
        }
        match code {
            Some(CLOSE_UNAUTHORIZED) => {
                self.finished = true;
                vec![Action::Emit(SyncEvent::Revoked), Action::Stop]
            }
            Some(CLOSE_BAD_REQUEST) => {
                self.finished = true;
                vec![Action::Emit(SyncEvent::IncompatibleServer), Action::Stop]
            }
            _ => vec![Action::Emit(SyncEvent::Disconnected), Action::Reconnect],
        }
    }
}

#[cfg(test)]
#[path = "../test/session.rs"]
mod tests;
