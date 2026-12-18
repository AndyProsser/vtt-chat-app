-- Connection diagnostics (0.9.x): what each player's link looked like, kept for 7 days for the operator, so "why did
-- they drop on Tuesday?" can be answered after the fact (`vtt-admin connections`). A row is either a sample of a
-- player's voice link (round-trip time, jitter, loss) or an event (came online, went offline, joined or left voice).
-- It holds numbers and a kind, no text. Deleted with the account or the campaign, and by the daily prune.
CREATE TABLE connection_log (
  id           BIGSERIAL PRIMARY KEY,
  at           BIGINT NOT NULL,
  campaign_id  UUID NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('sample', 'online', 'offline', 'voice-in', 'voice-out')),
  rtt_ms       REAL,
  jitter_ms    REAL,
  loss_pct     REAL
);
CREATE INDEX connection_log_at ON connection_log (at);
CREATE INDEX connection_log_user ON connection_log (user_id, at);
