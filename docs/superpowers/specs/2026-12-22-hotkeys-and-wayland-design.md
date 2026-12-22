# 0.9.5: hotkeys you can change, and global shortcuts on Wayland

**Designed with Andy, 2026-12-22; approved by Andy 2026-12-22.** Points marked **(my call)** were not discussed. Client only, no
wire change, so it is a patch.

## Why

On Wayland the global keys register and then never fire. Nobody can change a key. Andy asked for both on 2026-12-06,
and on 2026-12-22 added global push-to-talk.

**Found while designing:** push-to-talk on Left Ctrl does not work anywhere. The `hotkey_action` command is still in the
shell, but the page code that called it left in the pivot cleanup of 2026-11-05. The mute button's tooltip and the
Player Guide still promise it.

## Goals

- Push-to-talk, mute, the panel key, ending an aside and Recall work from any window on Windows, macOS, X11 and Wayland.
- A Hotkeys tab in Settings shows the keys, and changes them where the platform allows.
- A held key can never leave the microphone open by accident.

## Not goals

- Bare modifier keys (Left Ctrl alone) as global keys: they cannot be registered.
- Reading input devices directly. Mouse buttons or gamepads as keys.
- Changing anything on the server, or the Stream Deck and `--action` path.

## Approaches

| Choice                   | What it trades                                                           | Picked         |
| ------------------------ | ------------------------------------------------------------------------ | -------------- |
| `ashpd` for the portal   | One new dependency; typed requests and signals                           | **Yes** (Andy) |
| Plain `zbus`             | No new dependency; we own the request and signal handling                | No             |
| Desktop custom shortcuts | No code, but no key release, so no push-to-talk                          | No             |
| Reading `evdev`          | Works anywhere, but needs extra permissions and behaves like a keylogger | No             |

`ashpd` is pinned to **0.13**, which uses the `zbus` 5 the app already has. 0.14 would add a second `zbus` (6).

## What the spike showed (GNOME 50.1, Wayland, portal version 1, `ashpd` 0.14.3, the basics repeated with 0.13.13)

- A program with no app id is refused. Registering an id needs a desktop file named `<id>.desktop`, here
  `app.vttchat.desktop.desktop`.
- Press and release both arrive. A held key repeats the press about 30 times a second, then sends one release.
- Saved keys survive a restart. Asking for a different key for a saved shortcut is silently ignored.
- A clash is not reported: `Ctrl+Shift+Space` was accepted while 1Password kept it.
- Version 1 of the portal cannot open the desktop's screen for changing keys.
- Shortcuts must be bound on every launch; a new session lists none until they are.

Not tried: releasing the modifiers before the key, KDE, a locked screen, and release events from
`tauri-plugin-global-shortcut` on Windows.

## Design

### Keys

| Action       | Default        |
| ------------ | -------------- |
| Push to talk | `Ctrl+Alt+V`   |
| Mute, unmute | `Ctrl+Shift+M` |
| Panel        | `Ctrl+Shift+P` |
| End an aside | `Ctrl+Shift+E` |
| Recall       | `Ctrl+Shift+R` |

- **Left Ctrl goes away (my call).** One push-to-talk key that works everywhere replaces it. Bringing Left Ctrl back
  for the focused window would open the microphone on every `Ctrl+C`.
- Every action can be changed or cleared. Two actions cannot share a key.
- A new key needs a modifier, or is a function key, so ordinary typing is never taken **(my call)**.

### Push to talk

- **Releasing restores what was there before (my call).** Pressing while muted opens the microphone and releasing shuts
  it. Pressing while already open changes nothing, then or on release. Today's rule, release always mutes, would mute an
  open-mic player who brushed the key.
- Repeated presses are ignored while the key is held.
- The microphone is shut if the release can no longer arrive: the portal session closes or the keys are changed.
- The mute button, the tray or a DM's mute request during a hold wins; the release then changes nothing.
- The server-down and consent gates behave as now.

### Where the code goes

```mermaid
flowchart LR
  S[hotkeys.json] --> R{Wayland?}
  R -- no --> P[global-shortcut plugin]
  R -- yes --> W[portal via ashpd]
  P --> D[dispatch]
  W --> D
  D --> M[mic gate, panels, tray]
```

- The bindings are held by the shell in `hotkeys.json` in the app's config folder; a missing or unreadable file means
  the defaults.
- `dispatch` stays the one place that acts. The unused `hotkey_action` command is removed.
- On Wayland only the portal is used, and on other sessions only the plugin.

### Wayland identity

On Wayland the app writes `~/.local/share/applications/app.vttchat.desktop.desktop` (hidden from the app grid, named
"VTT Chat") at launch, before registering **(my call)**. One code path covers the AppImage, `.deb` and `.rpm` with no
packaging change. It binds at launch, so GNOME asks once, the first time.

If the portal is missing, refuses, or the player dismisses the dialog, the app runs as now and the tab says global keys
are unavailable and why. The tray and `--action` still work.

### The Hotkeys tab

- A new Settings tab listing each action and its key.
- **Windows, macOS, X11:** press Change, then the combination. A key the system refuses is reported and the old one
  kept. Reset restores the defaults.
- **Wayland:** read-only, showing the keys the desktop actually gave, updated when they change there, with a line saying
  to change them in the desktop's settings. It warns that another program using the same key is not reported.
- The mute button's tooltip names the real push-to-talk key. The Player Guide and install guide are updated.

## Tests

Pure parts in Rust: push-to-talk restore and repeat handling, the gates, reading and writing bindings, key parsing and
clash rules, the desktop file's text. The tab in Vitest. By hand: Wayland (GNOME) and Windows, holding the key from
another window.

## Done when

On GNOME Wayland and on Windows, holding the push-to-talk key in another window talks and letting go stops; mute and
Recall work from there; the tab shows the keys that are really in force.
