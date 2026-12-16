-- 0.9.0 (protocol 7): a recording's timeline can hold a timer step. Nothing writes one until 0.9.2.
ALTER TABLE recording_events DROP CONSTRAINT recording_events_event_check;
ALTER TABLE recording_events
  ADD CONSTRAINT recording_events_event_check
    CHECK (event IN ('started', 'paused', 'resumed', 'stopped', 'interrupted', 'sound', 'scene', 'chat', 'voice', 'group', 'aside', 'loot', 'timer'));
