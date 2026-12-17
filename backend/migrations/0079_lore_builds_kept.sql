-- Lore Import (0.9.1): builds are kept as a list (when, which sources, what is still waiting from each) so the DM can
-- manage them: deleting one takes its waiting suggestions with it and sends its sources back to the Build screen.
ALTER TABLE lore_builds ADD COLUMN created_at BIGINT NOT NULL DEFAULT 0;
ALTER TABLE lore_builds ADD COLUMN source_ids JSONB NOT NULL DEFAULT '[]';
-- Until now only the latest build of a campaign mattered and its sources were never recorded: older rows are noise.
DELETE FROM lore_builds b
 WHERE b.seq <> (SELECT max(seq) FROM lore_builds x WHERE x.campaign_id = b.campaign_id);
UPDATE lore_builds SET created_at = (extract(epoch FROM now()) * 1000)::bigint;
ALTER TABLE lore_items ADD COLUMN build_id UUID REFERENCES lore_builds (id) ON DELETE SET NULL;
CREATE INDEX lore_items_build_idx ON lore_items (build_id);
