-- Campaign memory joins the glossary (0.8.0, protocol 6 row 4): one list of the campaign's people, places and things,
-- whether the DM wrote them or the sessions taught them. Design: docs/tracker/specs/2026-12-04-0.8.0-campaign-memory-design.md.
-- Key rule (Andy, 2026-12-05): the DM's own words are never changed. A DM-owned entry keeps its text; the AI may only
-- record when it was seen and offer a passive suggested update (pending_gist).

ALTER TABLE glossary_terms DROP CONSTRAINT glossary_terms_kind_check;
ALTER TABLE glossary_terms ADD CONSTRAINT glossary_terms_kind_check
  CHECK (kind IN ('person', 'creature', 'place', 'group', 'item', 'quest', 'thread', 'spell', 'other'));

ALTER TABLE glossary_terms
  ADD COLUMN gist                       TEXT    NOT NULL DEFAULT '' CHECK (char_length(gist) <= 400),
  ADD COLUMN source                     TEXT    NOT NULL DEFAULT 'dm'
                                        CHECK (source IN ('dm', 'session', 'recall', 'import-text', 'import-audio')),
  ADD COLUMN visibility                 TEXT    NOT NULL DEFAULT 'dm' CHECK (visibility IN ('table', 'dm')),
  ADD COLUMN resolved                   BOOLEAN NOT NULL DEFAULT FALSE,
  -- True for anything the DM wrote or edited: the AI never changes its text.
  ADD COLUMN dm_owned                   BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN first_recording_id         UUID,
  ADD COLUMN last_recording_id          UUID,
  ADD COLUMN first_seen                 BIGINT,
  ADD COLUMN last_seen                  BIGINT,
  ADD COLUMN times_seen                 INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN times_recalled             INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN pending_gist               TEXT CHECK (char_length(pending_gist) <= 400),
  ADD COLUMN pending_gist_recording_id  UUID,
  ADD COLUMN embedding                  public.vector(256);

-- One-line facts between two entries (approach A: no scores). Written by the memory call from 0.8.1; served now.
CREATE TABLE glossary_relations (
  id                  UUID PRIMARY KEY,
  campaign_id         UUID NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
  from_id             UUID NOT NULL REFERENCES glossary_terms (id) ON DELETE CASCADE,
  to_id               UUID NOT NULL REFERENCES glossary_terms (id) ON DELETE CASCADE,
  fact                TEXT NOT NULL CHECK (char_length(fact) BETWEEN 1 AND 400),
  first_recording_id  UUID,
  last_recording_id   UUID
);
CREATE INDEX glossary_relations_from_idx ON glossary_relations (from_id);
CREATE INDEX glossary_relations_to_idx ON glossary_relations (to_id);

-- A memory entry whose name (any case) the DM already has: the DM's term wins. It absorbs the entry's aliases and
-- seen counts, and its gist only if the DM's own is empty (none was, before this migration added the column).
UPDATE glossary_terms g SET
  aliases = (SELECT coalesce(jsonb_agg(DISTINCT a), '[]'::jsonb)
               FROM jsonb_array_elements_text(g.aliases || m.aliases) AS a
              WHERE lower(a) <> lower(g.term)),
  gist = CASE WHEN g.gist = '' THEN m.gist ELSE g.gist END,
  first_recording_id = m.first_recording_id,
  first_seen = m.first_seen,
  last_seen = m.last_seen,
  times_seen = m.times_seen
FROM campaign_memory m
WHERE m.campaign_id = g.campaign_id AND lower(m.name) = lower(g.term);

-- Every other memory entry becomes a glossary entry the sessions taught: visible to the table (it came from what was
-- said there), not DM-owned. Memory kinds take the glossary's words.
INSERT INTO glossary_terms (id, campaign_id, term, kind, aliases, status, created_at, gist, source, visibility,
                            dm_owned, first_recording_id, first_seen, last_seen, times_seen)
SELECT m.id, m.campaign_id, m.name,
       CASE m.kind WHEN 'npc' THEN 'person' WHEN 'location' THEN 'place' WHEN 'faction' THEN 'group' ELSE m.kind END,
       m.aliases, 'approved', m.first_seen, m.gist, 'session', 'table', FALSE, m.first_recording_id, m.first_seen,
       m.last_seen, m.times_seen
  FROM campaign_memory m
 WHERE NOT EXISTS (SELECT 1 FROM glossary_terms g
                    WHERE g.campaign_id = m.campaign_id AND lower(g.term) = lower(m.name));

-- Kept, not dropped, for one release: an upgrade destroys nothing. Its rows now live in glossary_terms.
ALTER TABLE campaign_memory RENAME TO campaign_memory_premerge;
