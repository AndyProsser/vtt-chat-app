-- Recall (0.8.0, protocol 6): the DM's search over everything a campaign holds. Design:
-- docs/tracker/specs/2026-12-04-0.8.0-campaign-memory-design.md. Needs the pgvector extension: the Compose install
-- runs our vtt-chat-postgres image; a native install adds Ubuntu's postgresql-<major>-pgvector package.
-- In `public`, so every schema on the search path (and each test schema) sees the type and its operators.
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;

-- Short pieces of a campaign's text, each findable by meaning (embedding) and by word (tsv). `visibility` is stored,
-- never inferred: Recall (DM only) reads everything; anything a player could see reads only 'table'.
CREATE TABLE recall_passages (
  id            UUID PRIMARY KEY,
  campaign_id   UUID   NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
  source        TEXT   NOT NULL CHECK (source IN ('transcript', 'notes', 'dm-summary', 'dm-notes', 'handout', 'lore', 'chat')),
  recording_id  UUID   REFERENCES recordings (id) ON DELETE CASCADE,
  at_ms         BIGINT,
  ref           TEXT,
  label         TEXT   NOT NULL,
  visibility    TEXT   NOT NULL CHECK (visibility IN ('table', 'dm')),
  -- The recording_tracks ids of a transcript window, the chat_messages ids of a chat passage: what the privacy
  -- trigger below checks.
  source_ids    UUID[] NOT NULL DEFAULT '{}',
  text          TEXT   NOT NULL,
  tsv           TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', text)) STORED,
  -- 256 dimensions (Matryoshka-truncated nomic-embed-text, decided by the spike). NULL until embedded: full-text
  -- still finds it meanwhile.
  embedding     public.vector(256),
  model         TEXT,
  created_at    BIGINT NOT NULL
);
CREATE INDEX recall_passages_tsv_idx ON recall_passages USING GIN (tsv);
CREATE INDEX recall_passages_embedding_idx ON recall_passages USING hnsw (embedding public.vector_cosine_ops);
CREATE INDEX recall_passages_scope_idx ON recall_passages (campaign_id, source, ref);
CREATE INDEX recall_passages_recording_idx ON recall_passages (recording_id);

-- Defence in depth for the hard privacy rule (CLAUDE.md §8.4), as `forbid_private_transcripts` does for transcripts:
-- even a bug in the indexer cannot store a private track's words or a whisper as a passage.
CREATE FUNCTION forbid_private_passages() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM recording_tracks WHERE id = ANY (NEW.source_ids) AND private) THEN
    RAISE EXCEPTION 'a private track must never become a Recall passage'
      USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM chat_messages WHERE id = ANY (NEW.source_ids) AND recipient_id IS NOT NULL) THEN
    RAISE EXCEPTION 'a whisper must never become a Recall passage'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER recall_passages_not_private
  BEFORE INSERT OR UPDATE ON recall_passages
  FOR EACH ROW EXECUTE FUNCTION forbid_private_passages();

-- Per-campaign word counts, refreshed by each bulk index: full-text in Recall uses only a query's rare words
-- (in at most max(5, 2%) of passages), which keeps it fast at hundreds of sessions (spike, 2026-12-04).
CREATE TABLE recall_lexemes (
  campaign_id  UUID NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
  word         TEXT NOT NULL,
  ndoc         INTEGER NOT NULL,
  total        INTEGER NOT NULL,
  PRIMARY KEY (campaign_id, word)
);

-- Which model and size a campaign was last fully indexed with: a mismatch means re-embed (and Recall says
-- "learning" meanwhile).
CREATE TABLE recall_index_state (
  campaign_id  UUID PRIMARY KEY REFERENCES campaigns (id) ON DELETE CASCADE,
  model        TEXT    NOT NULL,
  dimensions   INTEGER NOT NULL,
  indexed_at   BIGINT  NOT NULL
);

-- What the DM opened in Recall: the next processing job promotes it into memory (0.8.1). One per DM, item and day.
CREATE TABLE recall_marks (
  id            UUID PRIMARY KEY,
  campaign_id   UUID   NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
  dm_user_id    UUID   NOT NULL,
  passage_id    UUID,
  entry_id      UUID,
  day           DATE   NOT NULL,
  opened_at     BIGINT NOT NULL,
  recording_id  UUID,
  promoted_at   BIGINT,
  CHECK (num_nonnulls(passage_id, entry_id) = 1)
);
CREATE UNIQUE INDEX recall_marks_once_a_day ON recall_marks (dm_user_id, (coalesce(passage_id, entry_id)), day);

-- Campaign-scoped jobs (a backfill, a re-embed) have no recording.
ALTER TABLE jobs ADD COLUMN campaign_id UUID REFERENCES campaigns (id) ON DELETE CASCADE;

-- Two mirrors for the worker, like online_users: until when a DM is searching (AI calls give way), and how many
-- people are in a voice room (heavy indexing on the server's CPU waits: no effect on active sessions).
ALTER TABLE instance_runtime
  ADD COLUMN recall_active_until BIGINT  NOT NULL DEFAULT 0,
  ADD COLUMN voice_users         INTEGER NOT NULL DEFAULT 0;
