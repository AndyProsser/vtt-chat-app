-- Near-miss names (0.8.2, phase 3): when the memory call names someone who is nearly an entry already known ("Osrick
-- Fennwater" for "Osric Fennwater") no second entry is made; the spelling waits here for the DM to accept it as an alias
-- or dismiss it. A dismissed one is remembered, so it does not come back. The screen for this is phase 5.
CREATE TABLE glossary_suggestions (
  id            UUID PRIMARY KEY,
  campaign_id   UUID   NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
  entry_id      UUID   NOT NULL REFERENCES glossary_terms (id) ON DELETE CASCADE,
  name          TEXT   NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  kind          TEXT   NOT NULL,
  aliases       JSONB  NOT NULL DEFAULT '[]'::jsonb,
  gist          TEXT   NOT NULL DEFAULT '' CHECK (char_length(gist) <= 400),
  recording_id  UUID,
  status        TEXT   NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'accepted')),
  created_at    BIGINT NOT NULL
);
CREATE UNIQUE INDEX glossary_suggestions_once ON glossary_suggestions (entry_id, lower(name));
CREATE INDEX glossary_suggestions_campaign_idx ON glossary_suggestions (campaign_id, status);
