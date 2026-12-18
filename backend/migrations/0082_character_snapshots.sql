-- How each linked character's D&D Beyond sheet read when a recording started and stopped (0.9.3). Kept so a reprocess
-- words the same state, however the sheet has changed since. Goes with its recording, and with its character.
CREATE TABLE character_snapshots (
    recording_id uuid NOT NULL REFERENCES recordings (id) ON DELETE CASCADE,
    character_id uuid NOT NULL REFERENCES characters (id) ON DELETE CASCADE,
    phase        text NOT NULL CHECK (phase IN ('start', 'end')),
    state        jsonb NOT NULL,
    taken_at     bigint NOT NULL,
    PRIMARY KEY (recording_id, character_id, phase)
);

CREATE INDEX character_snapshots_character_idx ON character_snapshots (character_id);
