-- Character portraits (0.9.3). The player's own writing from the sheet (never returned by any route), the short
-- portrait written from it and from play, and in which recordings each play trait was seen.
CREATE TABLE character_story (
    character_id          uuid PRIMARY KEY REFERENCES characters (id) ON DELETE CASCADE,
    story                 jsonb NOT NULL DEFAULT '{}',
    hash                  text NOT NULL DEFAULT '',
    read_hash             text NOT NULL DEFAULT '',
    hooks                 jsonb NOT NULL DEFAULT '[]',
    thin                  boolean NOT NULL DEFAULT false,
    nudged_at             bigint,
    nudged_recording_id   uuid,
    featured_at           bigint,
    featured_recording_id uuid,
    updated_at            bigint NOT NULL
);

CREATE TABLE portrait_lines (
    id           uuid PRIMARY KEY,
    character_id uuid NOT NULL REFERENCES characters (id) ON DELETE CASCADE,
    text         text NOT NULL,
    source       text NOT NULL CHECK (source IN ('sheet', 'play', 'hand')),
    edited       boolean NOT NULL DEFAULT false,
    removed      boolean NOT NULL DEFAULT false,
    approved     boolean NOT NULL DEFAULT false,
    created_at   bigint NOT NULL,
    updated_at   bigint NOT NULL
);

CREATE INDEX portrait_lines_character_idx ON portrait_lines (character_id);

CREATE TABLE portrait_sightings (
    line_id      uuid NOT NULL REFERENCES portrait_lines (id) ON DELETE CASCADE,
    recording_id uuid NOT NULL REFERENCES recordings (id) ON DELETE CASCADE,
    PRIMARY KEY (line_id, recording_id)
);

CREATE INDEX portrait_sightings_recording_idx ON portrait_sightings (recording_id);
