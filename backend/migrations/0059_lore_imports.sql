-- Lore import (0.8.0 stores and serves it, protocol 6 row 5; the extraction pipeline is 0.8.2). The DM gives what
-- happened before the story began, as text or a narration recording; the pipeline proposes entries, confident ones are
-- applied at once and only the unsure wait for the DM (key rule 1, Andy 2026-12-05). The narration audio is deleted once
-- it has been transcribed.
CREATE TABLE lore_imports (
  id          UUID PRIMARY KEY,
  campaign_id UUID   NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
  title       TEXT   NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  kind        TEXT   NOT NULL CHECK (kind IN ('text', 'audio')),
  status      TEXT   NOT NULL DEFAULT 'queued'
              CHECK (status IN ('queued', 'transcribing', 'extracting', 'ready', 'failed', 'applied')),
  -- The text given, or the narration's transcript once there is one.
  text        TEXT,
  media_id    UUID   REFERENCES media_files (id) ON DELETE SET NULL,
  -- What the pipeline proposes (only the unsure ones, from 0.8.2): see shared/src/types/lore.ts.
  proposals   JSONB,
  error       TEXT,
  created_at  BIGINT NOT NULL,
  applied_at  BIGINT
);
CREATE INDEX lore_imports_campaign_idx ON lore_imports (campaign_id, created_at);
