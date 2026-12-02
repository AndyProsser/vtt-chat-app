-- Whether this account gets the weekly email digest (protocol 5): on by default, and only ever sent when the operator
-- has set up mail. The setting is stored now; the job that sends the digest arrives with 0.7.2.
ALTER TABLE users ADD COLUMN email_digest BOOLEAN NOT NULL DEFAULT true;
