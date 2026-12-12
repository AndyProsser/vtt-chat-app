-- Second review (2026-12-12): the claim query's "an earlier session of this table is still being processed" rule joins
-- jobs on recording_id every few seconds, and deleting a recording or a campaign cascades into jobs by these columns.
-- Neither had an index, so both scanned the whole table.
CREATE INDEX IF NOT EXISTS jobs_recording_idx ON jobs (recording_id);
CREATE INDEX IF NOT EXISTS jobs_campaign_idx ON jobs (campaign_id);
