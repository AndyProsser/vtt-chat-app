# Installing the app

For players. The app is not signed with a paid Windows or Apple certificate, because those cost money every
year and this project is run by a group of friends, not a company. Your computer therefore warns you the first
time. The warning is about who published the app, not about anything found inside it. Only install it from
the link your DM or server operator gave you.

Your server also has a download page at `/download` (for example `https://your-server/download`) with the same
steps, one tab per system, and the download buttons.

> **Dev builds and real releases differ:** a real release (`vX.Y.Z`) publishes the Windows `.exe` and `.msi`, the macOS
> `.dmg`, and for Linux the AppImage, `.deb` and `.rpm`. A dev build (`-dev.N`) skips the `.msi` and `.rpm`, because
> those formats cannot carry a `-dev` version label; Fedora and openSUSE users on a dev build use the AppImage.

## Windows

1. Download the `.exe` installer (the `.msi` does the same job and suits managed PCs) and run it.
2. If a blue **"Windows protected your PC"** window appears, click **More info**, then **Run anyway**.
3. If your browser says the file is "not commonly downloaded", keep it: in Edge choose **Keep**, then
   **Keep anyway**; in Chrome choose **Keep**.

4. The installer asks whether to install for **just you** (no administrator rights needed) or for **all users**
   of the PC (asks for administrator permission). If you are not sure, choose just you. The `.msi` always installs for all users.

The warning goes away on its own as more people install the same file.

## macOS (Apple silicon or Intel)

The download page offers two files when your server has both: **Apple silicon** (M1 and later) and **Intel**. Not sure which Mac you have? Open the Apple menu and choose **About This Mac**: it says "Chip" for Apple silicon and "Processor" for Intel.

1. Open the `.dmg` and drag the app into **Applications**.
2. Try to open it. macOS says it **cannot be opened** or **is damaged**. It is not damaged; this is the
   unsigned-app block.
3. Open **System Settings → Privacy & Security**, scroll to the message about the app, and click
   **Open Anyway**. Confirm with your password. (On macOS 14 and older you can instead right-click the app
   and choose **Open**.)
4. If **Open Anyway** never appears, run this once in Terminal, then open the app again:

   ```bash
   xattr -dr com.apple.quarantine "/Applications/VTT Chat.app"
   ```

## Linux

Pick the one that suits your system. All three are the same app. **If you can, use the `.deb` or `.rpm`**: they
add the menu entry, the icon and the tray library for you. The AppImage runs anywhere, but you have to give it
its menu entry and icon yourself (see [below](#appimage-menu-entry-and-icon)).

| File        | Use it on                                                             | How                                                                     |
| ----------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `.AppImage` | Any distribution. Updates itself. Needs its menu entry added by hand. | `chmod +x *.AppImage`, then run it. No FUSE library is needed.          |
| `.deb`      | Debian, Ubuntu, Mint, Pop!_OS                                         | `sudo apt install ./VTT.Chat_*.deb`                                     |
| `.rpm`      | Fedora, RHEL, openSUSE                                                | `sudo dnf install ./VTT.Chat-*.rpm` (`sudo zypper install` on openSUSE) |

The AppImage needs a menu entry and icon of its own: see [AppImage: menu entry and icon](#appimage-menu-entry-and-icon).

The AppImage does not need `libfuse2`, which older AppImages did. It carries the newer runtime, checked on a clean Ubuntu 24.04 (2026-12-18): with only `fusermount3` it mounts itself, and with no FUSE tools at all it unpacks itself and runs.

All three update themselves from 0.9.0: click the update when the app offers it. For a `.deb` or `.rpm` your desktop asks
for your password once, and the app never sees it. (Coming from 0.8, install 0.9.0 by hand one last time.) If an update
will not install this way, the app offers the download page, and you install the newer file as above.

The app is called **VTT Chat** and has its icon in the application menu, the taskbar or dock, and the tray.

- **KDE Plasma:** the tray icon appears in the system tray by itself. The app is filed under Internet.
- **GNOME:** the tray icon needs the **AppIndicator** extension (Ubuntu ships it on; on Fedora install
  `gnome-shell-extension-appindicator` and enable it). Without it the app still runs and opens from the menu.
- On Wayland the desktop asks once to allow the app's global keys. Where the desktop has no support for them,
  **Settings → Hotkeys** says so, and the tray menu still works.

### AppImage: menu entry and icon

An AppImage is a single file, so the desktop does not know it exists: with nothing else, GNOME and KDE show a
generic icon in the dock and the app is missing from the application menu. One command fixes that. Or skip all
of this and use the `.deb` or `.rpm`.

Download the AppImage (it lands in `~/Downloads`), then run this, with your own server's address in place of `your-server` (the download page at `/download` fills it in for you):

```bash
curl -fsSL https://your-server/help/scripts/install-appimage.sh | bash
```

Then open **VTT Chat** from your application menu. If the icon looks generic, run the icon-cache command under
"No icon, or a generic one?" below, or log out and back in once.

> **"curl: command not found"?** Minimal installs of Ubuntu and Debian do not include `curl`. Install it with
> `sudo apt install curl` (Fedora: `sudo dnf install curl`), or use `wget`, which is often already there:
> `wget -qO- https://your-server/help/scripts/install-appimage.sh | bash`

What it does, all inside your home folder (no `sudo`): copies the newest `VTT.Chat*.AppImage` in `~/Downloads` to
`~/.local/opt/VTT.Chat.AppImage`, pulls the real icon out of it, and writes
`~/.local/share/applications/vtt-chat-app.desktop` with the icon given by full path, so no icon cache can hide it.
At the end it checks for the AppIndicator library the tray icon needs (on KDE as well as GNOME) and, if it is
missing, prints the one command to install it (`apt`, `dnf` or `pacman`); it never runs `sudo` itself.
The script is short and readable if you would rather check it first (download it with `curl -fsSL URL -o install-appimage.sh`,
look at it, then `bash install-appimage.sh`).

| To…                                 | Run                                                                                      |
| ----------------------------------- | ---------------------------------------------------------------------------------------- |
| Use an AppImage from somewhere else | add `-s -- /path/to/VTT.Chat.AppImage` after `bash` (so `… \| bash -s -- /path/to/file`) |
| Update to a newer AppImage by hand  | download it and run the same command again                                               |
| Remove it                           | add `-s -- --remove` after `bash`                                                        |

The app's own updater replaces the file in place, and the entry keeps working.

**No icon, or a generic one?** Check what is in your applications folder:

```bash
ls ~/.local/share/applications | grep -i vtt
```

`vtt-chat-app.desktop` is the entry the script made. `vtt-chat-app-handler.desktop` is the app's own hidden link
handler; leave it. If the icon looks generic, the desktop is showing an old cached picture. Run
`gtk-update-icon-cache -f -t ~/.local/share/icons/hicolor` (ignore an error if that folder does not exist). On
Ubuntu 24.04 that was enough to show the icon straight away; the install script now runs it for you. If the icon is
still generic, log out and back in.

### Linux: I cannot see the tray icon

The app still works without it: open **VTT Chat** from your application menu. The tray icon is only a shortcut
that shows whether you are live, muted or being recorded, so it is worth fixing.

**Why it happens.** GNOME removed its built-in tray. A small extension, **AppIndicator and
KStatusNotifierItem Support**, brings tray icons back to the top bar. Ubuntu includes it and turns it on. Plain
GNOME, Fedora, Debian and minimal installs often do not. KDE Plasma and most other desktops show tray icons
without any extension.

**Fix it (GNOME, including Ubuntu):**

1. Check whether it is installed and on:

   ```bash
   gnome-extensions list | grep -i appindicator
   ```

2. If nothing is printed, install it, then **log out and back in** (GNOME only loads new extensions at login):

   | Your system   | Install with                                             |
   | ------------- | -------------------------------------------------------- |
   | Ubuntu        | `sudo apt install gnome-shell-ubuntu-extensions`         |
   | Debian        | `sudo apt install gnome-shell-extension-appindicator`    |
   | Fedora        | `sudo dnf install gnome-shell-extension-appindicator`    |
   | Arch, Manjaro | `sudo pacman -S gnome-shell-extension-appindicator`      |
   | openSUSE      | `sudo zypper install gnome-shell-extension-appindicator` |

3. Turn it on. Either open the **Extensions** app and switch on "AppIndicator and KStatusNotifierItem
   Support", or run one of these (the name differs by distribution; use whichever `list` showed):

   ```bash
   gnome-extensions enable ubuntu-appindicators@ubuntu.com        # Ubuntu
   gnome-extensions enable appindicatorsupport@rgcjonas.gmail.com # Fedora, Debian, others
   ```

4. Quit VTT Chat (if it is running, use the tray menu or `pkill vtt-chat-app`) and start it again.

**Still nothing?**

- **AppImage only:** the tray also needs the AppIndicator library. Install `libayatana-appindicator3-1`
  (Ubuntu, Debian) or `libappindicator-gtk3` (Fedora). The `.deb` and `.rpm` bring it along.
- **KDE Plasma:** open **System Tray Settings** and make sure "vtt-chat" is set to **Always shown** (it can be
  hidden in the overflow arrow).
- **In a virtual machine** the top bar can be slow to show new icons. Log out and in, then try again.
- Still stuck? Tell your operator your distribution and desktop (`echo $XDG_CURRENT_DESKTOP`) and whether you
  used the AppImage, `.deb` or `.rpm`.

### Linux: spell checking in the text boxes

The text boxes where you write (chat, handouts, notes, session notes, a request to join) underline misspelt words
and offer suggestions when you right-click. The app brings **no dictionaries of its own**: it uses your system's,
in your system's language, and the words you add from the right-click menu are kept by the system. Windows and
macOS have this built in. On Linux it needs a dictionary for your language, which most desktops install only for
US English.

**Install a dictionary** (restart VTT Chat afterwards). The names below are for Australian English (`en_AU`):

| Your system                    | Install with                      | Other languages                                                                              |
| ------------------------------ | --------------------------------- | -------------------------------------------------------------------------------------------- |
| Debian, Ubuntu, Mint, Pop!\_OS | `sudo apt install hunspell-en-au` | `hunspell-en-gb`, `hunspell-en-us`, `hunspell-de`, `hunspell-fr`, … (`apt search hunspell-`) |
| Fedora                         | `sudo dnf install hunspell-en-AU` | `hunspell-en-GB`, `hunspell-en-US`, `hunspell-de`, … (`dnf search hunspell`)                 |
| Arch, Manjaro                  | `sudo pacman -S hunspell-en_au`   | `hunspell-en_gb`, `hunspell-en_us`, `hunspell-de`, … (`pacman -Ss hunspell`)                 |

The checker library itself (`enchant`) comes with the web view the app already needs, so the dictionary is the only
extra. To see what is installed:

```bash
ls /usr/share/hunspell | grep -i en_au
```

**Which language is used.** Your system language (`echo $LANG`, for example `en_AU.UTF-8`): the app asks for that
dictionary and falls back to the bare language (`en`). If `LANG` is `C` or empty it leaves the choice to the web view.
To check in another language as well, install its dictionary; the language of the system decides which is first.

**Not seeing underlines?**

- Check the dictionary is installed with the command above, then quit VTT Chat completely and start it again.
- Underlines appear in the text boxes only, not in single-line fields such as names.
- The AppImage has not been checked for this yet. If it shows no underlines with the dictionary installed, use the
  `.deb` or `.rpm` instead.

**Windows and macOS.** Nothing to install. The checker uses the languages set in Windows (Settings → Time &
language → Language) or macOS (System Settings → Keyboard → Text Input).

## If the app says "Update needed"

The app and the server must be on the same MAJOR.MINOR (0.7.x with 0.7.x). If they differ, the app stops and shows
**Update needed** (from 0.7.1; older apps show a banner instead). Press **Update now**, or, if the app is the newer
one, ask your DM to update the server. Patch differences (0.7.0 and
0.7.1) are normal and never warn.

## On a phone

Phones use the web app (sign in on the server's home page and you are taken into it). For voice and the rest of the
desktop app, open `/full-app` on the phone for a link to send to your computer. Downloads need a signed-in
session, so they happen on the computer.

## First run: connect the app

The app has no sign-in form and never asks for your password. You create your account on the **join page** in a
browser (the link, code or QR your DM gave you), then connect the app from there. On first launch the app shows
the table artwork and a Server field: enter your server and press **Connect**, and your browser opens the
server's page. Sign in or join there, then press **Open VTT Chat** and the app signs in by itself. If that does
not work, open **Other ways to connect** in the app to approve a code it shows, or type a code from the web page.
The steps in detail:

1. On the join page, after you have joined the campaign, you reach the **Connect** step.
2. Install and open the app, then do **one** of these:
   - click **Open VTT Chat** on the page (the browser asks to open the app: allow it); or
   - if the button does nothing (which can happen with the Linux AppImage), click **Can't open the app? Show a
     code** under it, then type the short code (like `ABCD-2345`) into the app's Connect screen, under **Have a
     code instead?**.
3. The link and the code last 5 minutes. If they expire, the page offers a new one.

Or start from the app: press **Connect** and it shows a code of its own with a QR code. Scan the QR with your
phone (or open the address it shows in any browser), sign in there if asked, and press **Approve**. If the recording notice changed since you last accepted it, the page shows
it first: accept it, then approve. (If the app itself says the notice changed, sign in on the web page, accept
it, and connect again.)

## Character portraits

On a server from 0.9.3 with AI on, your character card (Settings, Characters) has a **Portrait**: a few lines on how
the character behaves and looks, which the bard draws on. Change or remove any of them, or add your own.
A line read from your sheet is marked **Waiting to be accepted**: the bard does not use it until you or the DM accept
it, so check it gives nothing away. If your sheet is
linked, what you wrote under backstory, traits and appearance is read to suggest lines; other players never see that
writing. The DM can see and edit every character's lines, and also gets **hooks** drawn from that writing (secrets,
names and loose threads) on their brief, so write nothing there that your DM should not know.

## Updates

After the first install the app updates itself (a banner offers "Restart to update"). Updates are signed with
the project's own key, and the app checks that signature, so the warnings above only appear on the first
install. See [CLIENT-UPDATES.md](../architecture/CLIENT-UPDATES.md) for how that works.
