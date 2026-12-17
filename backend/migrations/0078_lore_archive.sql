-- Lore Import (0.9.1): a source that has been built and fully reviewed is archived (hidden from the Build screen, kept
-- for a while), and a finished build is announced once by email.
ALTER TABLE lore_sources ADD COLUMN archived_at BIGINT;
ALTER TABLE lore_builds ADD COLUMN notified BOOLEAN NOT NULL DEFAULT TRUE;
-- Builds that exist now were not announced and never will be; new ones start unannounced.
ALTER TABLE lore_builds ALTER COLUMN notified SET DEFAULT FALSE;
