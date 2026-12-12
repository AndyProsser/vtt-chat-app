-- 0.8.4: who heard each recording's start cue (2026-12-12). The capture gate: a player's audio is recorded only once
-- they have heard this recording's cue. It was kept in memory only, so after a server restart a recording that was
-- resumed captured nobody. Kept for the life of the recording, as part of its audit trail; it goes when the recording does.
CREATE TABLE recording_consents (
  recording_id  UUID   NOT NULL REFERENCES recordings (id) ON DELETE CASCADE,
  user_id       TEXT   NOT NULL,
  heard_at      BIGINT NOT NULL,
  PRIMARY KEY (recording_id, user_id)
);
