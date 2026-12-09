-- One search (0.8.2, phase 1): who may READ a passage is its own field. `visibility` keeps its meaning ("may feed a tale
-- the table reads"); `audience` says who may find and read the passage in a search: the DM alone, or every member.
-- The transcript is `table` for the first and `dm` for the second: the API gives it to the DM alone.
-- Existing rows take the safe side (`dm`); only a handout shared with the whole party is the members'.
ALTER TABLE recall_passages
  ADD COLUMN audience TEXT NOT NULL DEFAULT 'dm' CHECK (audience IN ('dm', 'members'));
UPDATE recall_passages SET audience = 'members' WHERE source = 'handout' AND visibility = 'table';

-- The session and character summaries (the tales) are passages too, so Recall finds them as History search does.
ALTER TABLE recall_passages DROP CONSTRAINT recall_passages_source_check;
ALTER TABLE recall_passages ADD CONSTRAINT recall_passages_source_check
  CHECK (source IN ('transcript', 'notes', 'dm-summary', 'dm-notes', 'handout', 'lore', 'chat', 'tale'));

-- A members-readable passage can only be of a kind members may read. A defence in depth, like the private-track trigger:
-- a bug in the indexer cannot make the transcript, the scribe's notes, the DM brief, DM Notes, lore or chat a
-- player's search result.
ALTER TABLE recall_passages ADD CONSTRAINT recall_passages_members_may_read
  CHECK (audience = 'dm' OR source IN ('tale', 'handout'));

-- 1: indexed before this release (no tales, chat not tied to its session); 2: indexed as of 0.8.2.
ALTER TABLE recall_index_state ADD COLUMN layout INTEGER NOT NULL DEFAULT 1;
