# Updating a `.deb` or `.rpm` install from the app

Short design. Approved by Andy 2026-12-16; built as Task 7 of the [0.9.0 close-out](../plans/2026-12-16-0.9.0-close-out.md).

## Why

On a `.deb` or `.rpm` install, **Update** opens the download page. The player then downloads the file, quits, installs it
with `sudo` and tidies up. Andy does this with a shell alias, and the only step that needs a person is the password. Since
it only starts when someone clicks Update, that person is already sitting there.

## What happens

```mermaid
sequenceDiagram
  participant P as Player
  participant A as App
  participant S as Server feed
  participant K as pkexec
  P->>A: Update
  A->>S: signed .deb / .rpm for this install
  A->>A: verify signature, write to a new private folder in /tmp
  A->>K: dpkg -i or rpm -U
  K->>P: the desktop's own password box
  alt installed
    A->>A: delete the file, restart into the new version
  else cancelled
    A->>P: back on the Update button, nothing changed
  else failed
    A->>P: what went wrong, and a button for the download page
  end
```

## Approaches

|                                                                         | For                                                           | Against                                                                                                |
| ----------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Run our own apt and dnf repositories                                    | Updates arrive with the system's                              | A repository to host, sign and keep for two formats. Overkill at this size                             |
| Switch on Tauri's built-in deb/rpm install as it is                     | Least code                                                    | If the password box is cancelled it shows a second box of its own, and pipes what is typed into `sudo` |
| **Tauri downloads and verifies, the app runs `pkexec` itself** (picked) | One prompt, the system's own; the app never sees the password | Slightly more code than switching Tauri's on                                                           |

## Decisions

- **One prompt, no fallback to another one.** Cancel means cancel. The app never asks for or handles a password.
- **The download page stays as the fallback**: no `pkexec`, a server whose feed has no package for this install, or an
  install that failed.
- **The package must be this app, at the version that was offered.** The signature proves the file is one of ours, not
  which release it is, so before the password box the app reads the package's own name and version. Otherwise a bad
  server could offer an old signed release as new and have it installed as root.
- **AppImage, Windows and macOS do not change.**
- **The feed gains `linux-<arch>-deb` and `linux-<arch>-rpm` entries.** It is not a new route, so it goes into 0.9.0.

## Limits

- The first build with this in it is installed by hand, one last time.
- Dev builds have no `.rpm`, so the rpm path can only be tried on a full release.
- `dpkg -i` and `rpm -U` do not fetch dependencies. A release that adds one fails to install this way and lands on the
  download page; its changelog should say so.
