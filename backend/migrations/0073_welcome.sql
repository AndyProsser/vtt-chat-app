-- 0.9.0 (protocol 7): the welcome whisper. One welcome per campaign (a note and an optional handout), the record of
-- who has been welcomed with which parts, and the card a whisper carries.

CREATE TABLE campaign_welcome (
  campaign_id UUID PRIMARY KEY REFERENCES campaigns (id) ON DELETE CASCADE,
  note        TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 4000),
  handout_id  UUID REFERENCES handouts (id) ON DELETE SET NULL,
  updated_at  BIGINT NOT NULL
);

ALTER TABLE handouts ADD COLUMN welcome BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX handouts_one_welcome ON handouts (campaign_id) WHERE welcome;

CREATE TABLE welcome_sends (
  campaign_id UUID   NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
  user_id     UUID   NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  note_at     BIGINT,
  -- Deliberately no foreign key: it records which handout was sent, and stays true after it is gone.
  handout_id  UUID,
  updated_at  BIGINT NOT NULL,
  PRIMARY KEY (campaign_id, user_id)
);

-- The card is snapshotted into the whisper, so it survives an offline resume and still names a deleted handout.
ALTER TABLE chat_messages ADD COLUMN card JSONB;
ALTER TABLE chat_messages ADD COLUMN welcome BOOLEAN NOT NULL DEFAULT false;
