-- 0.8.1: the operator's timings for letting go of people left in a table's voice room (shared TableRules).
-- NULL keeps the defaults.
ALTER TABLE instance_settings ADD COLUMN table_rules JSONB;
