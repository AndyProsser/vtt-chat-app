-- The scribe's notes for each piece of a stretch, saved as the piece is read (0.8.5). The chapter cache (0048) only
-- saves a chapter once the whole chapter is done, so a session with no pause and no scene — one stretch, no chapters —
-- lost every piece's work when the job died at hour five. This is the finer checkpoint beside it: one row per piece of
-- transcript read, so a retry starts at the piece it reached. `unit` is '' for the session's own notes and the chapter's
-- subject otherwise; `chunk_hash` is a hash of the piece's text, so a saved piece that no longer matches the text at
-- that index (the transcript was retranscribed, or the cut changed) is ignored rather than mixed into the new notes.
-- Scratch, like the chapter cache: cascades with the recording and is never served through the records API.
CREATE TABLE notes_chunk_cache (
  recording_id UUID    NOT NULL REFERENCES recordings (id) ON DELETE CASCADE,
  unit         TEXT    NOT NULL,
  chunk_index  INTEGER NOT NULL,
  chunk_hash   TEXT    NOT NULL,
  text         TEXT    NOT NULL,
  created_at   BIGINT  NOT NULL,
  PRIMARY KEY (recording_id, unit, chunk_index)
);
