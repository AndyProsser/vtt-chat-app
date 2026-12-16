-- Lore Import (0.9.1): the DM's sources, the builds that read them and what a build suggests. All of it is the DM's
-- alone. Replaces 0059's lore_imports, which no app ever wrote to; any row that holds text is kept as a source.
CREATE TABLE lore_sources (
  id           UUID   PRIMARY KEY,
  campaign_id  UUID   NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
  title        TEXT   NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  kind         TEXT   NOT NULL CHECK (kind IN ('text', 'markdown', 'paste', 'docx', 'pdf', 'image', 'audio')),
  status       TEXT   NOT NULL CHECK (status IN ('reading', 'ready', 'no-text', 'failed')),
  text         TEXT,
  media_id     UUID   REFERENCES media_files (id) ON DELETE SET NULL,
  -- sha256 of the text once read, of the bytes before. built_hash is what the last finished build read.
  content_hash TEXT   NOT NULL,
  built_hash   TEXT,
  created_at   BIGINT NOT NULL,
  updated_at   BIGINT NOT NULL
);
CREATE INDEX lore_sources_campaign_idx ON lore_sources (campaign_id, created_at);

CREATE TABLE lore_builds (
  id          UUID    PRIMARY KEY,
  campaign_id UUID    NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
  status      TEXT    NOT NULL CHECK (status IN ('queued', 'running', 'failed', 'done')),
  done        INTEGER NOT NULL DEFAULT 0,
  total       INTEGER NOT NULL DEFAULT 0,
  -- Which build is the latest; ids are random and clocks can tie.
  seq         BIGSERIAL
);
CREATE INDEX lore_builds_campaign_idx ON lore_builds (campaign_id, seq DESC);

CREATE TABLE lore_items (
  id          UUID   PRIMARY KEY,
  campaign_id UUID   NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
  body        JSONB  NOT NULL,
  -- JSON rather than UUID[], so an archive imported as a copy remaps the ids like any other JSON.
  source_ids  JSONB  NOT NULL,
  fingerprint TEXT   NOT NULL,
  state       TEXT   NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'accepted', 'skipped')),
  created_at  BIGINT NOT NULL,
  UNIQUE (campaign_id, fingerprint)
);
CREATE INDEX lore_items_waiting_idx ON lore_items (campaign_id, state, created_at);

-- Scratch: what the model said about one piece of one version of a source, so a retry does not ask again.
CREATE TABLE lore_chunks (
  source_id    UUID    NOT NULL REFERENCES lore_sources (id) ON DELETE CASCADE,
  content_hash TEXT    NOT NULL,
  chunk_index  INTEGER NOT NULL,
  result       JSONB   NOT NULL,
  PRIMARY KEY (source_id, content_hash, chunk_index)
);

-- Where a place is (the template's `(in: …)`). Stored from 0.9.1, served with the memory map.
ALTER TABLE glossary_terms
  ADD COLUMN parent_id UUID NULL REFERENCES glossary_terms (id) ON DELETE SET NULL
  -- Deferred, so an archive can bring a place in before the place that contains it.
  DEFERRABLE INITIALLY DEFERRED;

INSERT INTO lore_sources (id, campaign_id, title, kind, status, text, content_hash, created_at, updated_at)
SELECT id, campaign_id, title, 'paste', 'ready', text, encode(sha256(convert_to(text, 'UTF8')), 'hex'),
       created_at, created_at
  FROM lore_imports
 WHERE text IS NOT NULL AND btrim(text) <> '';
DROP TABLE lore_imports;
