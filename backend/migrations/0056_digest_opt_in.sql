-- The weekly digest is opt-in (Andy, 2026-12-04): nobody has chosen it yet, because no digest has ever been sent, so every
-- account is set to off once and new accounts start off. `last_digest_at` is when this account was last considered for one
-- (or when they turned the setting on), so a restart cannot send twice and the first digest covers only what follows.
UPDATE users SET email_digest = false;
ALTER TABLE users ALTER COLUMN email_digest SET DEFAULT false;
ALTER TABLE users ADD COLUMN last_digest_at BIGINT;
