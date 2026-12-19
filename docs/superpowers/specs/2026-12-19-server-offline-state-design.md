# Showing that the server is down

Approved by Andy, 2026-12-19, after a power cut to the server left the app looking normal.

## Why

Only the tray icon changed: the app emitted `sync:connection` and no screen listened. The window kept the last status
and player list, and a power cut took up to 90 seconds to notice.

## Approaches

| Option                                          | Trade-off                                                                     |
| ----------------------------------------------- | ----------------------------------------------------------------------------- |
| **A. Show offline, recover by itself (chosen)** | Unmistakable and no clicks after a blip; needs the previous status remembered |
| B. Switch the player to Offline                 | Simple, but everyone clicks Online again after every drop                     |
| C. Full-window "server down" screen             | Hides chat and history already on screen                                      |

## Behaviour

- After **10 s** without the server: a "Can't reach the server" banner, the status reads OFFLINE and cannot be changed,
  the player list is greyed, and sending and starting a recording are disabled. Typed text is kept. Mute still works.
- When the server returns everything comes back by itself. If voice gave up during the outage, the player goes back to
  the status they had, unless they chose another in the meantime, left that table or signed out, or the server was away
  for more than **10 minutes** (a microphone must not open unattended).
- Desktop: a dead link is noticed after **45 s** of silence (the server pings every 30 s).
- Phone web app: the same banner. A browser cannot see server pings, so while the page is visible it asks the server
  every 30 s and drops a connection that does not answer.
- If the app is started while the server is down, it shows the same state, and loads the campaign list when it can.

No wire change: a patch release.
