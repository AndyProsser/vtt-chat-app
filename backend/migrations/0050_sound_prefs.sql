-- Favourites and hot slots (keys 1 to 5) follow the account between devices (protocol 5). One row per account;
-- the sound ids are not checked here (a deleted sound just drops out when the app reads them).
CREATE TABLE sound_prefs (
  user_id    UUID PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  favourites JSONB  NOT NULL DEFAULT '[]'::jsonb,
  hot_slots  JSONB  NOT NULL DEFAULT '{}'::jsonb,
  updated_at BIGINT NOT NULL
);
