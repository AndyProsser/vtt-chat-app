-- How each linked character's D&D Beyond sheet read when a recording started, every few minutes while it ran and when
-- it stopped (0.9.3). Kept so a reprocess
-- words the same state, however the sheet has changed since. Goes with its recording, and with its character.
CREATE TABLE character_snapshots (
    recording_id uuid NOT NULL REFERENCES recordings (id) ON DELETE CASCADE,
    character_id uuid NOT NULL REFERENCES characters (id) ON DELETE CASCADE,
    phase        text NOT NULL CHECK (phase IN ('start', 'during', 'end')),
    -- One row each for the start and the end (0); the time it was read for one taken in between.
    reading      bigint NOT NULL DEFAULT 0,
    state        jsonb NOT NULL,
    taken_at     bigint NOT NULL,
    PRIMARY KEY (recording_id, character_id, phase, reading)
);

CREATE INDEX character_snapshots_character_idx ON character_snapshots (character_id);
