-- Lore Import keeps Word files: a fourth kind of stored file. It is never served to anyone, only read by the worker.
ALTER TABLE media_files DROP CONSTRAINT media_files_kind_check;
ALTER TABLE media_files ADD CONSTRAINT media_files_kind_check
  CHECK (kind IN ('image', 'pdf', 'audio', 'document'));
