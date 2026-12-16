-- 0.9.0 (protocol 7): premade loot. An item the DM prepares ahead has no drop time until it is dropped, so a NULL
-- `dropped_at` is "still on the shelf": players never see it, and the DM's list marks it.
ALTER TABLE loot_items ALTER COLUMN dropped_at DROP NOT NULL;
