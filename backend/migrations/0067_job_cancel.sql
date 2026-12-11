-- 0.8.3: the operator can stop a job (`vtt-admin jobs cancel`, `jobs restart`, `campaign delete --cancel-jobs`). A
-- cancelled job is never claimed again and holds no later session back; its worker notices and aborts the model call it
-- is in. `progress` is the worker's latest line about what a running job is doing, for `jobs show`.
ALTER TABLE jobs DROP CONSTRAINT jobs_state_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_state_check
  CHECK (state IN ('queued', 'running', 'done', 'failed', 'cancelled'));
ALTER TABLE jobs ADD COLUMN progress TEXT;
ALTER TABLE jobs ADD COLUMN progress_at BIGINT;
