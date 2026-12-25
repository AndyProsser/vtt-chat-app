-- Lore Import links (0.9.6). Pairs the DM deleted, so the link pass does not add them again (stored in either
-- order: the reader sorts them, and an import gives the entries new ids), the pieces of a source already asked
-- about, and how far each campaign's latest run got.
CREATE TABLE lore_link_removed (
    id          uuid PRIMARY KEY,
    campaign_id uuid NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
    from_id     uuid NOT NULL REFERENCES glossary_terms (id) ON DELETE CASCADE,
    to_id       uuid NOT NULL REFERENCES glossary_terms (id) ON DELETE CASCADE,
    UNIQUE (campaign_id, from_id, to_id)
);

CREATE TABLE lore_link_asked (
    source_id uuid NOT NULL REFERENCES lore_sources (id) ON DELETE CASCADE,
    key       text NOT NULL,
    PRIMARY KEY (source_id, key)
);

CREATE TABLE lore_link_runs (
    campaign_id uuid PRIMARY KEY REFERENCES campaigns (id) ON DELETE CASCADE,
    status      text NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
    done        integer NOT NULL DEFAULT 0,
    total       integer NOT NULL DEFAULT 0,
    added       integer NOT NULL DEFAULT 0,
    updated_at  bigint NOT NULL
);
