-- 0.8.4: `vtt-admin jobs pause` / `resume`. A row here means the queue is paused: no worker claims an AI job (processing
-- a session, Recall's indexing) until it is removed; deleting and purging recordings still run. One row at most.
CREATE TABLE jobs_paused (
  only_row  BOOLEAN PRIMARY KEY DEFAULT true CHECK (only_row),
  since     BIGINT  NOT NULL
);
