-- Recall spike: one schema per fixture scale (real, s50, s200, s800). Indexes are built after loading.
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS passages (
  id           text PRIMARY KEY,
  session_no   int  NOT NULL,
  source_type  text NOT NULL,
  ref          text NOT NULL,
  text         text NOT NULL,
  tsv          tsvector GENERATED ALWAYS AS (to_tsvector('english', text)) STORED,
  e768         vector(768),
  e256         vector(256)
);
