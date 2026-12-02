-- What the Devices list can show to tell one device from another (protocol 5). Parsed once, at sign-in, from the
-- request's User-Agent; no IP address is kept (decided 2026-12-02). Older sessions simply have none.
ALTER TABLE sessions
  ADD COLUMN device_os      TEXT,
  ADD COLUMN device_browser TEXT,
  ADD COLUMN device_kind    TEXT;

-- The desktop app signs in through a device request, so the agent has to wait there until it is approved.
ALTER TABLE device_requests ADD COLUMN user_agent TEXT;
