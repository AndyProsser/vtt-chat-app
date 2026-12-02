-- When a person last read a table's chat (protocol 5), so the campaign list can say how much is new and a phone and
-- a desktop agree. A table with no row starts counting from the first time its list is read.
CREATE TABLE chat_reads (
  user_id     UUID   NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  campaign_id UUID   NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
  read_at     BIGINT NOT NULL,
  PRIMARY KEY (user_id, campaign_id)
);
