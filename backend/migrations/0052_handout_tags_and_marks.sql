-- Handout tags (the DM's) and each person's own pin and archive marks (protocol 5). The marks are per person:
-- one player pinning a handout does not pin it for anyone else.
ALTER TABLE handouts ADD COLUMN tags TEXT[] NOT NULL DEFAULT '{}';

CREATE TABLE handout_marks (
  handout_id UUID    NOT NULL REFERENCES handouts (id) ON DELETE CASCADE,
  user_id    UUID    NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  pinned     BOOLEAN NOT NULL DEFAULT false,
  archived   BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (handout_id, user_id)
);
