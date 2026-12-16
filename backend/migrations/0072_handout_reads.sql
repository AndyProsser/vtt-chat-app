-- Which handouts each player has read (protocol 7, 0.9.0). The mark lives with the pin and archive marks, one row per
-- person per handout: no row means unread, and a row with `read_at` null is one the person marked unread again.
ALTER TABLE handout_marks ADD COLUMN read_at BIGINT;

-- Upgrading: every handout a player can already see is marked read once, so the new unread count starts empty and only
-- what is shared from now on stands out (the alternative, everything starting unread, would greet every established
-- table with a large number).
INSERT INTO handout_marks (handout_id, user_id, pinned, archived, read_at)
SELECT h.id, m.user_id, false, false, (extract(epoch FROM now()) * 1000)::bigint
  FROM handouts h
  JOIN memberships m ON m.campaign_id = h.campaign_id AND m.role = 'player'
 WHERE h.visibility = 'all'
    OR EXISTS (SELECT 1 FROM handout_recipients r WHERE r.handout_id = h.id AND r.user_id = m.user_id)
ON CONFLICT (handout_id, user_id)
  DO UPDATE SET read_at = COALESCE(handout_marks.read_at, EXCLUDED.read_at);
