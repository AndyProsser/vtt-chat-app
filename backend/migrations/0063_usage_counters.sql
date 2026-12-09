-- Usage counters (0.8.2, phase 2): which features a server's tables use, counted on the server and kept for its
-- operator alone. Off by default. A row is a count: it holds no text, no name, no account. Design:
-- docs/tracker/plans/2026-12-09-0.8.2-phase-2-usage-counters.md.
ALTER TABLE instance_settings
  ADD COLUMN usage_counters TEXT NOT NULL DEFAULT 'off' CHECK (usage_counters IN ('on', 'off'));

-- One row per day, campaign and feature. No foreign key: a deleted campaign's counts stay the operator's history.
-- A campaign-less use (a sign-in, say) has a NULL campaign, kept apart from the rest by a sentinel in the key.
CREATE TABLE usage_daily (
  day          DATE    NOT NULL,
  campaign_id  UUID,
  feature      TEXT    NOT NULL CHECK (char_length(feature) BETWEEN 1 AND 64),
  uses         INTEGER NOT NULL DEFAULT 0,
  people       INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX usage_daily_key ON usage_daily (day, coalesce(campaign_id, '00000000-0000-0000-0000-000000000000'::uuid), feature);

-- Who has been counted today, so nobody is counted twice. `person` is a hash with the day's random salt; both it and
-- the salt are deleted when the day is over, so a past day cannot be traced to anyone.
CREATE TABLE usage_seen (
  day          DATE NOT NULL,
  campaign_id  UUID,
  feature      TEXT NOT NULL,
  person       TEXT NOT NULL
);
CREATE UNIQUE INDEX usage_seen_key ON usage_seen (day, coalesce(campaign_id, '00000000-0000-0000-0000-000000000000'::uuid), feature, person);
CREATE TABLE usage_salt (
  day   DATE PRIMARY KEY,
  salt  TEXT NOT NULL
);
