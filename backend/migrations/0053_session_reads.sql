-- Which recorded sessions a person has read (protocol 5). Per account, so a phone and a desktop agree. A session with
-- no row here is unread.
CREATE TABLE session_reads (
  user_id      UUID   NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  recording_id UUID   NOT NULL REFERENCES recordings (id) ON DELETE CASCADE,
  read_at      BIGINT NOT NULL,
  PRIMARY KEY (user_id, recording_id)
);
