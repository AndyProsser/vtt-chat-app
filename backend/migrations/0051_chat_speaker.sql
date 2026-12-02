-- The Game Master speaking as a non-player character (`/npc`, protocol 5): the name shown instead of theirs.
ALTER TABLE chat_messages ADD COLUMN speaker TEXT;
