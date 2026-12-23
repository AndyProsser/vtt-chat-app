# Player guide

For players of a table that runs on VTT Chat App. Running the table? The [DM guide](DM-GUIDE.md) has the tools only a Dungeon Master (DM) sees. **Draft (2026-11-10).** Some
steps have only been tried by the author; where a screen may look different from what is written, trust the
screen and tell us.

> **About the pictures.** The screenshots in this guide are **simulated**: the real screens, drawn from a test
> table ("The Sunken Temple", a DM and five players) and placed in a plain window or phone outline. Your
> window's title bar will look like your own computer's. The tales, the DM brief and the scribe's notes shown are
> real output of the local AI on a short test recording. They are made by [`scripts/screenshots/`](../../scripts/screenshots/README.md).

## Get the app and join a table

Your DM (or whoever runs the server) sends you an **invite**: a link, a short code, or a QR code to scan
with your phone.

1. **Open the invite link** in a browser. It shows the table's name and asks you to **agree to the recording
   notice** (the table may be recorded; see [Recording and summaries](#recording-and-summaries)), then create your account
   (or sign in, if you already have one).
2. The page then shows a **download for your computer** (Windows, macOS or Linux). Install it and open it (Windows and macOS warn about an unknown publisher the first time; [installing the app](INSTALLING-THE-APP.md) shows how to get past it).
3. In the app, enter your server's address (the page shows it, for example `vtt.example.com`), and sign in with
   the same email and password. The table appears.

**Forgot your password, or no email arrives?** Ask the person who runs the server for a **one-time code**,
and choose "sign in with a code". Some servers offer "Sign in with" a company or group account; use that
button if you see it.

> **Good to know: the animated dragon.** On a wide browser window, the server's home page plays a short looping
> clip behind its headline. It stays a still picture if your window is narrower than about 700 pixels (screen
> scaling counts), on a phone, in a data-saving mode, or when your computer asks for **reduced motion**. On
> Windows that last one is the setting **Settings → Accessibility → Visual effects → Animation effects**: with it
> off, browsers (Edge, Chrome, Firefox) show the still picture. Nothing is wrong; turn the setting on and
> reload if you would like to see it move.

> **Good to know: Windows with animations off.** Some Windows machines have **Animation effects** switched off
> by policy (a school or work computer, for example) and you cannot change it. The app respects that setting: the
> home page stays a still picture, and anything that would slide or move is skipped. Things that fade still fade
> (a loot item you or someone else takes dims out of the list over about half a second instead of sliding away),
> so nothing is lost, it just looks plainer. Before 0.5.4 a loot item could vanish at once with its gap closing a
> second later on such a machine; that was a bug and is fixed.

The app lives in your **system tray** (the little icons by your clock). Click its icon to open the window; the
icon shows whether you are connected and whether the table is being recorded. On some Linux desktops the
tray needs an extension (GNOME: "AppIndicator"); without it the app still works, you just open it from your
applications menu. [Fixing a missing tray icon](INSTALLING-THE-APP.md#linux-i-cannot-see-the-tray-icon).

## Your first minutes

<img src="../images/screens/desktop-table-player.png" alt="The main window as a player sees it: the people at the table down the left, chat with a whisper and a loot card, the recording timer at the top" width="420">

_A player's window in light mode: Bram is talking (the ring), Dorn is muted, and a recording is running._

The window has, from top to bottom:

- **The bar**: the table (click to switch), a red **recording timer** (a dot and the time) when a session is being recorded, then
  small buttons: (for the DM) sound effects and voices, **handouts**, the **party inventory**, **session history**, the **Campaign** book (a dot shows when join requests are waiting) and the **Settings** cog. Each drops its panel down inside the window. There is no Quit button in the window: the app is meant to keep running, so quit from the **tray icon**.
- **The rail** (the round portraits on the left): everyone at the table. Their portrait glows while they
  speak. Hover over one for a card with their character, small icon chips for armour class, hit points and special senses (when their character is linked to D&D Beyond), and a **Details** button for the full breakdown; for the DM it also shows how good their connection is. On the phone web app, tap a portrait.
- **The chat** (middle): messages, whispers, and cards for handouts and loot.
- **The bottom bar**: your **status** (the coloured pill: ONLINE green, AWAY amber, OFFLINE grey), your **microphone button**, a **level meter**, and the message box.

Nothing joins voice by itself. The app opens **Offline**; choose Online when you want to talk
([Status: Online, Away, Offline](#status-online-away-offline)).

**While the window is closed or behind others**, the tray icon gets an **orange dot** when something new
arrived (hover for the count; opening the window clears it). Public chat gives the dot. During a game
(you are in voice and a recording is running), whispers and shared handouts also give the dot and a
desktop notification; outside a game, whispers wait for you in the chat. Session reminders and changes, and
"summary ready", always pop up. Details: [NOTIFICATIONS.md](../architecture/NOTIFICATIONS.md).

## Status: Online, Away, Offline

One switch says whether you are at the table. It is the **coloured pill above the microphone button** (click it to
change it), the **Online / Away / Offline** items in the tray menu, and **Settings → Profile → Status**.

| Status      | You are…                                                            |
| ----------- | ------------------------------------------------------------------- |
| **Online**  | in voice, with your microphone as you left it                       |
| **Away**    | in voice but your microphone is closed (it reopens when you return) |
| **Offline** | out of voice. Chat still works                                      |

- **Away happens by itself** when your screen locks or the screensaver starts, and after 10 minutes with no
  keyboard or mouse (change it in Settings → Profile; "Never" turns it off). When you unlock or use the
  computer, you are back. If you pick Away yourself, it stays until you change it.
- **Gone half an hour or more?** You are still back when you return, but your microphone **stays closed** until you
  unmute. And if your computer slept for 10 minutes or more, the app comes back **Offline**.
- **Unmuting while Away** means you are back: you go Online.
- If you press **unmute while Offline**, the app asks "Connect to Voice Channel?". Say yes to join with your
  microphone on.
- Everyone at the table sees your status on your portrait: green (Online), amber (Away), grey (Offline), or a
  faint ring (**Disconnected**: your app is closed or you are signed out).

## After the game: nobody left connected

When a recording stops, a **Session over** banner appears at the top of chat after 30 seconds. **Hang Up** takes you
Offline: you leave voice and keep chat. The tray menu has **Hang Up** whenever you are in voice, recording or not.

If it looks as though you have walked off, the app warns you with a sound, a notification, the main window and a
**Stay connected** tray item. Press it (or the button in the window) within a minute, or you go Offline.

| The app asks when…                                   | After (unless your server changed it) |
| ---------------------------------------------------- | ------------------------------------- |
| you are the only one in voice                        | 5 minutes                             |
| nobody has spoken since a recording stopped          | 10 minutes                            |
| you have been automatically Away                     | 30 minutes                            |
| nobody has spoken at all                             | 60 minutes                            |
| you have been connected a long time, talk or no talk | 2 hours after a stop, 6 hours in all  |

None of these happen **while a recording is open**, so a quiet listener is never dropped.

The DM can also **End Session**. The banner then shows **Stay** with a one-minute countdown: press it to talk on
(**Hang Up** stays there for later), or you go Offline. The checks above still apply after you press Stay.

## Voice

<img src="../images/screens/desktop-settings-audio.png" alt="Settings, Audio: microphone, speaker, compatibility audio, background noise, automatic volume and microphone volume" width="420">

- **Mute and unmute**: click the microphone button, or press **Ctrl+Shift+M**. While muted, **hold
  Ctrl+Alt+V to talk** (push to talk): it works from any window, and letting go mutes you again. If your microphone is already open, the key changes nothing. The tray icon and the button show whether your microphone is live. Muting also lets go of your microphone, so your computer's "microphone in use" light goes out.
- **If the DM asks you to mute**: your microphone closes and a notice says who asked, with an **Unmute** button for when you are back (a pop-up says so too if the app is hidden). It is only a request: you can unmute at once, and the DM can never unmute you.
- **If the DM takes you aside**: a banner says you are in a private talk with the DM and how long it has run. Only the two of you hear each other, and it is never recorded. **End** in the banner, or **Ctrl+Shift+E**, ends it whenever you like.
- **Meter**: green is normal talking, amber is loud, red is too loud. It shows what the table hears after
  the app has cleaned your sound, so typing and fans you have filtered out do not show.
- **Echo and noise**: if people hear an echo of themselves, wear headphones. In **Settings → Audio**
  you can pick your microphone and speakers, set your **microphone volume**, and choose a **Background
  noise** level: Off, Light, Standard (removes fans and air conditioning), or Strong (also hides typing and
  mouse clicks between words; adds a very small delay). If your voice gets clipped on Strong, use Standard.
- **Test your voice**: the flask icon before **Voice tone** (Settings → Audio) opens a short test. Record 5 or 10
  seconds, then play it back in each tone to choose one by ear. Nothing is saved or sent; hiding the test stops it.
- **Automatic volume** keeps quiet and loud talkers at a similar level; switch it off to set your volume
  yourself.
- **I use headphones** (Settings → Audio): switch it on if you wear headphones or a headset. It turns echo
  cancelling off, which keeps the crisp top of your voice; the room around you comes through a little more too, so a
  headset microphone can sound very slightly open or roomy. Leave it off on speakers, or the table hears itself
  echo. Takes effect the next time you join voice.
- **A character's sheet**: hover a portrait for the character's quick numbers and click the card for the full details. If the character is linked to a D&D Beyond sheet, a small **link icon** at the top right of the card, and of the details, opens that sheet in your browser (on the phone, in a new tab). Anyone at the table can open anyone's linked sheet; there is no icon when none is linked.
- **Each person's volume**: hover their portrait and use the slider, or open **Settings → Players** to set everyone in one place (up to 400%, with a reset button). It is remembered for that person on this computer, so a quiet microphone only needs fixing once.
- **Compatibility audio** (Settings → Audio): leave it off. The app runs its own audio, which is what gives you
  the volumes above and echo removal for everything the app plays. If voice sounds wrong on your computer
  (crackling, no sound, the wrong device), switch it on and join voice again: the system's own audio layer takes
  over, without each person's volume, the microphone volume, or echo removal for character voices. If the app
  cannot open your sound card it uses compatibility audio for that call by itself.
- **Each table is its own voice room.** If you switch tables, you leave one room; choose Online to join
  the next.

## Hotkeys

**Settings → Hotkeys** lists your keys:

| Key              | What it does                                                         |
| ---------------- | -------------------------------------------------------------------- |
| **Ctrl+Alt+V**   | Push to talk (hold)                                                  |
| **Ctrl+Shift+M** | Mute or unmute                                                       |
| **Ctrl+Shift+P** | Show or hide the window                                              |
| **Ctrl+Shift+E** | End an aside                                                         |
| **Ctrl+Shift+R** | Open Recall (DM)                                                     |
| **Ctrl+Shift+H** | Open Help                                                            |
| **Ctrl+Shift+Q** | Hang Up, go Offline and close the windows; the app stays in the tray |

A DM with a recording open stops it before **Ctrl+Shift+Q** will hang up. While VTT Chat runs, these keys are taken
from other programs: a browser, for one, uses Ctrl+Shift+Q to quit and Ctrl+Shift+H for history. Change or clear any
you would rather keep.

They work from any window. On
Windows and macOS you can change or clear each one there: press **Change**, then the new combination.

On Linux with Wayland your desktop holds the keys. The first time the app starts, the desktop asks you to allow them;
after that the tab shows what they are, and you change them in the desktop's own settings. On GNOME, the **Open
settings** icon at the top right of the tab takes you there: click **Global Shortcuts** on the page it opens. If another program already
uses one of the keys, nothing tells you: pick a different one there.

## A Stream Deck, or your own shortcuts

The desktop app can be driven from the command line, so anything that can run a command can be a button for it: a
Stream Deck key, or a custom shortcut in your desktop's keyboard settings. The app has to be running already.

| Command                             | What it does                                                        |
| ----------------------------------- | ------------------------------------------------------------------- |
| `vtt-chat-app --action toggle-mute` | Mutes or unmutes. Outside voice it opens the app and offers to join |
| `vtt-chat-app --action end-aside`   | Ends the private talk you are in                                    |
| `vtt-chat-app --action open-recall` | Opens Recall (DM)                                                   |
| `vtt-chat-app --status`             | Prints the app's state, for a button that shows it                  |

There are more for a deck. A button that does not apply does nothing, such as a player pressing a DM's button, and none
of them opens the main window except `open-chat`:

| `--action`               | Who      | What it does                                                                  |
| ------------------------ | -------- | ----------------------------------------------------------------------------- |
| `toggle-recording`       | DM       | Starts recording (from a call), or stops the open recording                   |
| `toggle-recording-pause` | DM       | Pauses or resumes the recording                                               |
| `toggle-soundboard`      | DM       | Opens or closes the soundboard                                                |
| `stop-sounds`            | DM       | Stops sounds, scenes and your voice effect for the table, like `/sounds stop` |
| `toggle-handouts`        | Everyone | Opens or closes the handouts                                                  |
| `toggle-loot`            | Everyone | Opens or closes the party inventory                                           |
| `toggle-away`            | Everyone | Online becomes Away and Away becomes Online; nothing when Offline             |
| `toggle-offline`         | Everyone | Offline joins voice (Online); Online or Away leaves voice (Offline)           |
| `open-chat`              | Everyone | Brings the main window forward on the chat, opening it if closed              |

`--status` answers at once with one line of JSON:

```json
{
  "running": true,
  "state": "in-call",
  "status": "online",
  "connected": true,
  "inVoice": true,
  "muted": false,
  "recording": "off",
  "unread": 2
}
```

For a button that changes its look, `state` is the one word to go by, and `muted` says whether to draw it muted. They
are the same two things the tray icon shows:

| `state`        | Tray icon                |
| -------------- | ------------------------ |
| `disconnected` | Grey, with a greyed logo |
| `not-in-call`  | Grey                     |
| `in-call`      | Green                    |
| `away`         | Amber                    |
| `recording`    | Red                      |
| `paused`       | A red ring               |

When you are in a call with your microphone closed, `muted` is `true` and the icon has a white slash through its dot.
`status` is your own status, `online`, `away` or `offline`, including when the app marks you Away by itself. If the app is
not running, `running` is `false`. Push-to-talk is not offered: a button whose release went missing would
leave your microphone open.

## Chat and whispers

<img src="../images/screens/desktop-table-gm.png" alt="The main window as the DM sees it in dark mode: in-character lines, an action, lines in Infernal and Dwarvish, out-of-character notes, a whisper and its reply, and a loot card" width="420">

_The DM's window: speech in character, an action (`/me`), two languages, out-of-character lines, and a whisper with Cassiel that nobody else sees._

Type in the message box and press **Enter** to send. **Ctrl+Enter** (or Cmd+Enter, or Shift+Enter) starts a new line, so a message can run to several lines. On a phone the on-screen Enter key always makes a new line, and the Send button sends. **Type `/` to see the commands**:
a list opens above the box. Up and Down move, Tab or Enter completes, Esc closes (or tap a row). A plain line is
**in character**; the commands are for the exceptions and for style.

| Type                            | What it does                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/say words`                    | What your character says aloud, in Common: shown in quotes in a serif face. Right after `/say` a list of languages opens (Elvish, Dwarvish, Draconic and the rest of the D&D set): **Tab** or Enter picks one, and the line is styled to suit with a small "in Elvish" caption. A language is only used when you pick it, so `/say orc ahead!` is plain speech unless you confirmed Orc. The words are never changed |
| `/take [item]`, `/stash [item]` | Take an item that is still available, for yourself (`/take`) or for the party stash (`/stash`). A list of what is available opens as you type; with no item it opens the inventory on the Available tab                                                                                                                                                                                                              |
| `/do action` (or `/me`)         | A small action, often one that might call for a skill check, mostly outside combat (in a fight, say it aloud): `/do nods to the trader`, `/do jumps the puddle`. Shown with a small icon before it (a d20 for a skill check, or a picture matched to the first word: jump, dance, shout, cast, hide, nod and a few dozen others, best effort)                                                                        |
| `/ooc words`                    | Out of character: small and muted with an OOC tag. **Never recorded**                                                                                                                                                                                                                                                                                                                                                |
| `/tell name words` (or `/w`)    | Whisper to one person at the table. The name completes as you type                                                                                                                                                                                                                                                                                                                                                   |
| `/dm words`                     | Whisper to the DM                                                                                                                                                                                                                                                                                                                                                                                                    |
| `/late [note]`                  | Posts "running late" (OOC) **and** marks you late for the next session                                                                                                                                                                                                                                                                                                                                               |
| `/cant [note]`                  | Posts "can't make it" (OOC) **and** marks you as not coming                                                                                                                                                                                                                                                                                                                                                          |
| `/work`                         | Posts "still at work" (OOC) and marks you late                                                                                                                                                                                                                                                                                                                                                                       |
| `/brb`, `/afk`, `/back`         | A ready-made OOC note. No RSVP change                                                                                                                                                                                                                                                                                                                                                                                |
| `/loot`                         | Open the party inventory (desktop app)                                                                                                                                                                                                                                                                                                                                                                               |
| `/help`                         | Open this guide for your role: a help window on the desktop, a new tab on the web (the phone menu has **Help** too). Nothing is sent to the table                                                                                                                                                                                                                                                                    |
| `/voice name` (DM only)         | Change your character voice (desktop app)                                                                                                                                                                                                                                                                                                                                                                            |

- The DM has one more, `/npc`, to speak as a character: see the [DM guide](DM-GUIDE.md#speak-as-a-character-npc).
- A line starting with `/` that is not a command is sent as plain text; if it looks like a typo you are warned
  first, and pressing send again posts it as text.
- Out-of-character lines stay visible to the table but are **never recorded, never in a transcript or a
  summary, and never found by search**. Everything else you type in public is part of the story.
- Your own messages are on the right with a warm tint; the DM's public messages have a gold edge and a
  "DM" tag. Whispers are coloured differently and say who they are between.
- **Whispers are private** to the two people. The server stores them for those two only, they are never
  recorded and never appear in a transcript or summary.
- Chat history stays when you reconnect. Missed whispers come back after you reconnect.

## Handouts

<img src="../images/screens/desktop-handouts.png" alt="The Handouts window as the DM sees it: a note shown to the table and a DM-only draft" width="400"> <img src="../images/screens/phone-handouts.png" alt="Handouts on a phone" width="220">

The DM shares **handouts**: a **note** (text), a **set of pictures** (one to twelve, for example a map), or
a **PDF**. Each can have a short caption.

- They appear in the chat as a card. A note shows its first three lines; a picture shows a larger picture
  with arrows to flip through a set; a PDF shows a paperclip. A small mark at the top right of the card says who it was shared with:
  two people for **the whole party**, a padlock for **private** (only some players have it, and you are one).
- **Click a card** to open it big, in its own window you can place beside the game. Pictures have **zoom**
  buttons (also Ctrl + the mouse wheel; drag to move around), which is useful for a large map. A PDF is
  read page by page inside the window.
- A note can set a few words, or a whole inscription, in an **in-world language's own typeface**: write
  `[Khazad ul barak](lang:dwarvish)`, or put a longer passage in a fenced block named for the language. Anywhere else it
  reads as plain text. **Settings, Appearance** has switches to turn the language fonts, or the decorative document fonts,
  down or off if they are hard to read.
- Only the DM can edit a handout (open it and press the pencil). For a set of pictures the pencil also shows a
  strip to move a picture earlier or later, remove one (never the last), or add another. The handouts button in the bar lists
  everything shared with you.
- **Giving a handout out (desktop).** Each handout has a share button whose icon says who has it: **nobody**
  (a crossed-out eye), **some players** (a person with a plus), or **the whole party** (two people). As the DM, **left-click** it to share
  with the whole party, or **right-click** it to pick players: tick one to give it to them privately (only they, and you,
  know), tick again to take it back, and **Hide handout** under the list returns it to a draft. Left-click on a handout
  already shared with the party does nothing, so a stray click never pulls it back. A player sees the button only on a
  handout shown to them privately; left-click passes it to the whole party.
- **Keeping the list tidy.** Each handout has three controls: **Share** (whose icon says who has it), **open in its
  own window**, and a **menu** with Edit (DM), Pin, Archive and, set apart, Delete (DM). A long name is cut short, with the
  whole name on hover. **Pin** a handout to keep it at the top (it wears a small pin on its corner: press it to unpin), or
  **archive** it to tuck it under a counted
  **Archived** heading (a search still finds it). Pins and archive are yours alone. The DM adds `#tags` when editing a
  handout; the filter chips (Pinned, Hidden, Private, Party, and any tag) narrow the list. The phone shows pins, tags and who has a
  handout, and the DM can add a picture or map from it; sharing, pinning and archiving are done on the desktop.

### What is new

A handout you have not read has a small **dot**. Open it, or leave it in view in the list for a couple of seconds, and the dot
goes; click the dot to mark it unread again. The Handouts button (and the phone's Handouts tab) shows how many you have not
read. It is yours alone. The **welcome handout**, if the DM made one, is always at the top of your list: you cannot unpin or
archive it. A new player is also whispered a short welcome from the DM when they join, with a card that opens it.

On the desktop, typing `/handouts` in the message box opens your handouts, and `/history` opens the session history.

## Loot and the party inventory

<img src="../images/screens/desktop-loot-player.png" alt="The party inventory as a player sees it: an item to take, items taken for the party and by a player, coin split five ways" width="400"> <img src="../images/screens/phone-loot.png" alt="The Loot tab on a phone" width="220">

The DM drops items and coin into the **party inventory**, and a card appears in the chat.

- **Click the card** to open it: you see the description and what you can do.
  - A free item: **Take** it for yourself, or **Store** it in the party stash.
  - Something you took or were given: **Store** it for the party, or **Return** it to the table.
  - Something you stored: **Return** it.
  - Coin can be **split** equally among chosen players (in the inventory window).
- The DM can only **give** an item to one named player, never to the party.
- Everyone can always see what is still unclaimed (the inventory window, "Still in the pool").
- **Re-drop** (DM): an item still on the table can be posted into the chat again; the card **moves** to the bottom (there are never two cards for one item).
- **Claimed** ("added to my sheet" before 0.7.0): a small round check box at the right of an item you hold, the party stash and your share of split coin. Tick it once the item is on your real game sheet, and it counts as **claimed**. It unticks itself whenever the item moves, only you see your own ticks (the DM never does), and while it is ticked the item's take, store and put-back buttons are greyed out: untick it first to move it.
- The inventory has five tabs: **New | Available | Mine | Party | All**. It opens where there is something to do: **New** (what still needs adding to your sheet) if there is anything, otherwise **Available** (what is left to take), otherwise **Mine**. **New** and **All** are grouped, **New** as **Mine** and **Party stash** and **All** as **Available**, **Mine** and **Party stash**; only in **New** does each heading have an icon that ticks the whole group. The Loot icon shows how many are waiting. The buttons are icons: hover (or long-press) for what each does.
- Coin in the chat has the same **split** button as the inventory.

## Recording and summaries

<img src="../images/screens/desktop-history.png" alt="Session history: the tale of the session, then each part" width="380"> <img src="../images/screens/phone-history.png" alt="The History tab on a phone, with the tale of a session" width="220">

_The tale of a session, in the app and on a phone. This one is real output from a two-minute test recording._

When the DM starts a recording, **every app plays a clear "recording" cue** and the **recording timer** shows in the
bar and on the tray icon. Your voice is only recorded **after your app has played the cue**; if you join late
you hear it first.

- Each person is recorded separately; the server turns it into a **transcript** and **summaries** after the
  session. Lines typed in the **public chat** during a recording are included, marked "(typed)".
- **Never recorded or transcribed:** whispers, sound effects from the DM's soundboard, and anything private.
- **Who tells the tale** (DM): **Campaign → General → Storyteller** picks one of the storytellers the server offers (on the phone: tap the table's name, then pick one under **Storyteller**) (the Tavern Bard by default). Everyone can see who it is. Your server's operator decides which storytellers, how long the tales may be and how strong the language may be.
- **Read them later** with the **session history** button: the tale of the session, its heroes and its chapters as tabs (**The Tale, The Heroes, The Story**, and for the DM **The Notes**), and a search across the tales (the transcript is not searched). Sessions you have not read have a filled dot in front of their title and are counted on the History button; one counts as read after 5 seconds open. Press the dot to mark a session read (it turns hollow) or unread again, and the open-envelope icon at the top (beside the pop-out button on the desktop, in the heading row on the phone) marks them all read. A search result names its session and opens at the match. On the desktop the pop-out button beside the tabs opens a session in a window of its own.
  The DM also sees a private brief and the scribe's notes (the plain list of what happened that the tales were told from) on **The Notes** tab. The word-for-word transcript is not shown to players; a DM can read it in the desktop app, as a **Transcript** tab, after turning on **Settings → Profile → App → Include dev builds**.
- **If the DM drops** (their computer crashes or their network goes), the recording carries on for a short
  grace period (30 seconds by default). After that **any player** can pause, resume or stop it from the top
  bar. If everyone disconnects, it stops by itself.
- While a recording runs the DM cannot switch tables or hand over the DM role; stop it first.

## Sessions and reminders

<img src="../images/screens/desktop-campaign-sessions.png" alt="Campaign, Sessions: the next session with its answers" width="400"> <img src="../images/screens/phone-sessions.png" alt="The Sessions tab on a phone with the three answers" width="220">

The DM schedules sessions (date, time, length). You see the next one in **Campaign → Sessions** (the book button in the top bar), and you can
answer **Can make it / Late / Can't**. The server sends reminders 24 hours and 1 hour before. They also show as a desktop notification, even when the app is hidden. Choose what you want to hear about, and set **quiet hours** (no pop-ups, for example overnight), in **Settings → Notifications**.

### Choosing a table

The table switcher (the table's name in the top bar) lists every table you are at as a card: a round badge for your role
(a crown when you run it, a person when you play), the table's name, how many players sit at it, and the DM with their
picture. The next session sits joined under its card with your answer (**Can make it / Late / Can't**), each button carrying a badge with how many
players gave that answer; once you have answered, the other two fade (they still work), and at a table you run they are
disabled. Answering never changes tables. The table you are at is highlighted. Hover the session to read its description
(only when it has one); on a phone, open the arrow at the end of the strip. The same card appears on the
first-run chooser and on the phone.

### On your phone

<img src="../images/screens/phone-chat.png" alt="The phone web app: the table and its chat" width="240">

Open `https://<your server>/app` in your phone's browser and sign in with your email and password, or with a
one-time code. You get five tabs: **Chat** (the table's chat and your whispers; you can reply or whisper to one
person), **Sessions** (when the next one is, and your answer), **Handouts** (what the DM has shown you), **Loot** (the party's inventory: take what the DM drops, store it for the party, put it back; the DM can give an item to a player) and
**History** (the tales of past sessions). There is **no voice** on the phone: use the desktop
app for that. It does not buzz you when closed; the desktop app does that. **Menu → Sign out** when you are on
someone else's phone.

**The table's page.** Tap the table's name at the top: you read its description and who tells its tales; the DM edits the name and description there, and a player can leave the table. The DM's **menu → Invite** makes the invite link, with a **QR code** another phone can scan. If your browser is too old for the app (Safari before 16.2, for example) you see a notice asking for a newer one.

## Your character and settings

Handouts, Party inventory, Session history, Campaign and the Soundboard **drop down inside the main window** (since 0.6.7); the **pop-out** button at the top right of each opens it in its own window. **Settings, Appearance, Always pop screens out** makes them always open as windows.

Open **Settings** (the cog). It has five tabs:

- **Profile**: your photo and player name. **Click your photo to change it** (a small X on its corner removes it).
  **Click your name**, which has a dotted underline, to rename it: Enter saves, Escape cancels. The sign-out icon is
  at the top right. Below are your **status** and when to go Away, and an **App** section with the app and server
  versions, **updates** (with the include-dev-builds switch) and **start with the computer**.
- **Appearance**: your **theme** (light or dark follows your computer unless you choose), **Always pop screens out**,
  and the switches for the language and document fonts.
- **Audio**: microphone, speakers, compatibility audio, noise filter, volume, and, for the DM, **hear sound effects myself**.
- **Notifications**: what you are told about (chat, whispers, handouts and loot, sessions) and **quiet hours**. **Other tables** chooses what the table switcher shows for tables you are not at: a quiet count of what you missed (and a dot when a recording starts there), for **All chat**, **Whispers to me** only, or **None**. It never makes a sound or a pop-up. If your server has email set up, **Weekly email** (off until you turn it on) sends one short email on Fridays with counts only, never any text, and nothing when nothing is new. On the phone these are in **Menu → Notifications**.
- **Players**: each person's volume (and, for the DM, each player's connection).

The **Campaign** book in the top bar holds the table itself. Its tabs are **General** (the name, description and
storyteller; the DM edits them), **Characters** (players), **Sessions**, and for the DM **Manage** (join requests,
invites and handing over the DM role), **Notes** and **Glossary** ([DM guide](DM-GUIDE.md)).

- **Characters** (players; a DM's own character waits, untouched, while they are DM): each character's name, picture, and an optional **D&D Beyond link**. Paste your
  public character's link and the app keeps your name, race, class, level and the numbers under your name up to
  date (only if the server's operator turned this on; if not, the box says so). **Sync now** forces a refresh.
  **While a character is linked, its name, race, class, level and picture come from D&D Beyond and cannot be edited here**: change them
  on the sheet and Sync, or Unlink to edit them yourself. A linked character shows its armour class, hit points,
  passive perception and six abilities as tiles, its classes with their subclasses ("Monk 5 (Way of the Open Hand) / Cleric 4 (Life Domain)") and any special senses (Darkvision, Tremorsense and so on, with their range). The bin button deletes a character (only from this campaign; your D&D Beyond sheet is not touched). A row of portraits at the top lets you look at each character (click one); **Activate** on the card, after a confirmation, makes it the one the table sees
  and the plus adds another; with the sync on, adding starts from a pasted sheet link (read first, so a private or wrong link leaves nothing behind), and a button fills it in by hand.
  Activating a character switches who the table sees you playing, on every screen at once. Characters belong to one campaign, so to use the same sheet in two campaigns add it in each. The same is on the phone
  web app: menu, **My characters**.
  **Leave** the campaign is at the bottom of this tab.
- **Sessions**: upcoming sessions and your answer. The DM schedules a session with the calendar-plus icon at the
  top right.
- **Hand over the DM role** (DM, **Manage**): you and a player swap places in one step.

**Finding a table.** If you are not in a campaign yet, or want to join another, open the table switcher (the table's
name in the top bar) and press **Find a table** (the compass button at its top right). Tables that are open to requests
are listed with their DM and player count. Choose **Request to join**, add a short note if you like (up to 280
characters) and send it. The card then reads **Request sent**, and you can **Withdraw** until the DM answers. If the DM
says no, the card reads **Not this time** and shows the date you can ask again, a week later. You get a pop-up when
the DM answers, and if you are already in another campaign a strip appears with a **Switch** button. An invite link
still works as before.

**Letting people ask (DM).** In **Campaign → Manage**, the **Join requests** section has an **Allow join** switch.
Public means other players can find your table and ask to join; Private hides it. Invite links work either way. Waiting requests show the person's name, their
note and how long ago they asked; **Approve** adds them as a player and **Decline** sends a no. A number on the Manage
tab and a dot on the Campaign button show that someone is waiting. Turn the pop-ups on or off in Settings, then
Notifications.

By default you only get finished releases. To try early versions, turn on **Settings → Profile → App → Include dev
builds**; they may be rough. When a new version is available a banner says so; it installs only when you click
"Restart to update", and never in the middle of a game on its own. If your server moves to a new version, the app shows
an **Update needed** screen until you update: it finds the update itself, and installs it only when you press
**Update now** (on a Linux `.deb` or `.rpm` your desktop asks for your password first; if the update cannot be installed
that way, the app offers the download page). If the app is the newer one, it tells
you to ask whoever runs your server. **Quit** is always available.

## When something is wrong

**“Can’t reach the server”:** the server, or your network, is down. You don't need to do anything: the app keeps trying, and puts you back in voice if you were in it and the server returns within 10 minutes; after longer, choose **Online** yourself. What you see behind the message is how things were when the connection went. Anything you were typing is kept.

| Problem                                    | Try                                                                                                             |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| I cannot hear anyone / they cannot hear me | Check your status is **Online** and you are not muted; choose the right devices in Settings → Audio             |
| There is an echo                           | Wear headphones; check that Settings → Audio → Compatibility audio is off                                       |
| Typing or fan noise is heard               | Settings → Audio → Background noise (Standard or Strong)                                                        |
| I cannot connect at all                    | Check the server address; ask your operator whether the server is up (`/status` page)                           |
| Voice works for others but not me          | Your network may block voice; try another network or a phone hotspot                                            |
| I cannot see the tray icon (Linux)         | Install and turn on the AppIndicator extension: [steps](INSTALLING-THE-APP.md#linux-i-cannot-see-the-tray-icon) |
| I forgot my password                       | Ask the server's operator for a one-time code                                                                   |
| The window is blank for a second           | Windows open with a "Loading…" screen and fill in; if it never does, close and reopen it                        |
| A picture or map is too small to read      | Click its card, then use zoom                                                                                   |

If something looks broken, tell your DM or operator what you were doing and what you saw.
