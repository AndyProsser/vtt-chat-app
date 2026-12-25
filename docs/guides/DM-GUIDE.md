# DM guide

For the Dungeon Master (DM) of a table that runs on VTT Chat App: the controls only the DM sees. Everything a player
can do is in the [Player guide](PLAYER-GUIDE.md); this guide adds to it. **Draft.** Where a screen looks different from
what is written, trust the screen and tell us.

> **About the pictures.** The screenshots are simulated, as in the Player guide.

<img src="../images/screens/desktop-soundboard.png" alt="The sound drawer: character voices, stingers and scenes" width="380"> <img src="../images/screens/desktop-groups.png" alt="Voice groups: the Main Party and a place to start a new group" width="380">

<img src="../images/screens/desktop-history-gm.png" alt="Session history as the DM sees it: the tale split into tabs (The Tale, The Heroes, The Story, The Notes), here on The Heroes" width="300"> <img src="../images/screens/desktop-loot.png" alt="The party inventory as the DM sees it, with the tools to drop items and coin" width="300"> <img src="../images/screens/desktop-quality.png" alt="Settings, Players: each person’s volume, and for the DM each player’s latency over the last two minutes" width="300">

_Top: the sound drawer (voices, stingers, scenes) and the voice groups, which live on the left panel. Bottom: a session's heroes on their own tab (the DM also has The Notes), the inventory with the DM's drop tools, and each player's connection quality (Elowen's link is the slow one). The campaign's own settings (join requests, invites, handing over the DM role) are in Campaign → Manage:_

<img src="../images/screens/desktop-campaign-manage.png" alt="Campaign, Manage: join requests, invite links, and handing over the DM role" width="380"> <img src="../images/screens/desktop-history-notes.png" alt="The Notes tab, with the DM brief and the scribe’s notes" width="380">

## DM notes and the glossary

- The **Campaign** button in the top bar (a book, after Session history) opens the Campaign window; its **Notes** and **Glossary** tabs are yours only. **Notes** is one page of
  Markdown for the whole campaign: secrets, non-player characters, places, whatever you need. A new page starts with a few
  headings to prompt you; delete any you do not want. **Reading** shows the page with a list of its headings on the right
  (click to jump) and the attachments under it (click one to preview a picture or PDF). **Editing** (the pencil) is the
  Markdown editor, where you can also attach pictures and PDFs. Links open in your normal browser, never inside the app.
  **On the phone** the DM has the same page (menu, **DM notes**): read it, tap the pencil to edit, jump to a
  heading, and attach or open pictures and PDFs. The glossary is the desktop app's.
- **Glossary** is your campaign's words: names, places, items, spells, with the other ways each is said. Since 0.8 it is
  also the campaign's **memory**: the people, places, groups, quests and threads the sessions taught are listed beside
  your own terms. **Your own words are never changed by the AI**; at most it suggests an update you can take or ignore.
  Players never see either tab, and the server refuses them if they ask.
- The notes and attachments are part of a campaign's export. The server's operator sets how large one attachment may be.

## The memory map

The **Memory map** button in the toolbar (also in the Campaign window's header), or `/campaign map`, opens your campaign's memory as a map in its own
window. It is yours alone, on the desktop app, and it changes nothing.

- Each dot is a Glossary entry, coloured by kind and larger the more it has come up. A line is a link from your sessions or your notes.
  A dashed ring marks an entry only you can see. Suggested terms you have not approved are not shown.
- **Click a dot** to fade everything but its neighbours and see its card, with what each link says and
  **Open in Recall**.
- **Find** a name or nickname and press **Enter** to focus it. The kind buttons hide and show each kind.
- **Drag** to move around and use the **wheel** to zoom. Names disappear when you are zoomed far out.
- The **slider** shows what the campaign knew at each session, and **Play** walks through them. Terms you typed that
  have never been said are there from the start. A link appears once both of its ends have.
- The Glossary list is the way to the same entries with a keyboard or screen reader.

## Lore Import: bring in what you already have

On a server with the AI switched on, the **Campaign** window has a **Lore Import** button in its header, beside Recall. It opens Lore Import in a window of its own, so Notes stays just your notes.

1. **Add your material**, in any order and as messy as it is: paste text, or add text, Markdown, Word, PDF and picture
   files. For talking instead of typing, add a voice memo or press **Record** (leave voice or mute first). A recording
   is transcribed on the server and its audio is then deleted; open the pencil on it to fix names it misheard.
2. **Press Transmute.** The AI reads (it turns a jumble of material into something ordered, which you review; nothing changes until you accept it) what is new or changed. On a small server this takes a while; leave it, and you get a
   notification when it is ready.
3. **Answer the suggestions.** They come in four stages, shown as pills with how many are left in each: **Notes**,
   **Memory**, **Handouts** and **Loot**. **Notes** shows your whole note with every change marked in place, what it
   replaces in red above what it writes in green, with the section named on each; **Accept** or **Decline** each change (a
   long unchanged stretch is folded; tap it to open it). On the desktop, **Rendered** shows the note as it will read.
   If two of your sources disagree, you pick which is right, or neither, after the note. **Memory** and **Handouts** are
   cards, and so is **Loot** on the desktop (with **Accept all** beside the title). On the phone **Loot** is one
   screen of tick boxes: everything starts ticked, and one button adds what is ticked and declines the rest. A
   **Decline** stays declined, and anything you already have (a handout by its title or its words, loot by its name) is
   not suggested again. Names that are plainly in your material and new to the campaign go into the glossary without
   asking.

Nothing here is shown to players: handouts are made unshared, loot is prepared and not dropped, and your sources are
findable in Recall by you alone. A source you delete leaves Recall with it; what you already accepted stays.

### On your phone

The web app has the same thing: **Lore import** in the menu, or the button at the top of **Notes**. Tap the big button
and talk, tap it again to stop. It uploads straight away, named by the date and time, with an Undo if it was nothing.
Keep the page open while you talk; if the phone locks or a call comes in, what you said so far is added.

The page looks the same on a phone and in a desktop browser: the record button, Files / Photo / Text, your sources in
a list, and Transmute at the bottom. Press Transmute when you're ready, then the list icon beside the title, which shows how many
suggestions are waiting. They come one at a time, and each answer is saved as you tap it,
so stop whenever you like and finish later, on the phone or at your computer.

### When it's done

Press Transmute, then put the phone down. If your server sends mail, one email tells you the transmutation has finished and how
many suggestions are waiting. A source that has been transmuted, and whose suggestions you have all answered, moves to
**archived**: hidden from the next transmutation but kept. The **Transmutations** button beside the review button lists every one you
have run, newest first, each with a pill showing how many of its suggestions are still to review. Open one to see its
files: **Restore** one, **Move to Notes** (a map or a PDF becomes a Notes attachment) or delete it. Your server deletes
archived files 30 days after they were archived (its operator can change that). **Cancel** a transmutation that is running, or
**Delete** one that has finished, and the suggestions still waiting from it are removed with it (anything you already
accepted stays) while its files go back to the Transmute screen. Nothing you accepted depends on its source.

**Links.** After each transmutation the AI reads your files again for how your people, places and things are connected,
and adds those links to the Glossary and the memory map. **Find links** does the same for files you imported before,
archived ones included. A link from your notes is yours alone until a session brings the same connection up: nothing
taken from your notes reaches what players read. The AI can get one wrong, so look through them. Delete a link from its
entry in the Glossary and it stays deleted. Only approved entries are linked.

## Recall: find any memory mid-session

The players want to visit the random trader from three sessions ago, and nobody remembers his name. Open **Recall** from
the tray menu (**Recall…**), press the Recall button at the top of the **Campaign** screen or press **Ctrl+Shift+R**, and describe what you remember: _the trader with the cart_.

- Results come as you type. First up to three **cards** (people, places and things the campaign has met, with the
  sessions they were seen in), then up to ten **moments**, quoted with where they came from: a session and the time in
  it, your notes, DM Notes, a handout, imported lore or the chat. Matched words are highlighted.
- It reads like a search: moments that hold your words come first, with every match highlighted, and keep their
  formatting (bold, lists, checklists). Below them, under **Might be related**, come up to five found by meaning alone,
  so _trader_ can still find _peddler_. It does not write an answer; it finds what was said and written. **All**, **Last 3** and **Last 10** choose which sessions to search (notes, handouts and lore are
  always included).
- **Click a moment** to read it in full, with the text around it and your words highlighted (a PDF's text is not
  shown around, since it reads badly). The link under it takes you to the real thing: a handout or a DM Notes PDF opens
  **at the page**, DM Notes text at its heading, and a moment from a session opens that session's transcript **at that
  time** (with "Include dev builds" on). Opening one tells the campaign's memory it mattered, and the next session
  remembers it; you never have to do anything with it.
- It is **yours only**: players have no Recall, and the server refuses them. Whispers and private talk are never searched.
- Mid-session it finds everything up to the last session, plus tonight's chat and your notes; what is said tonight is
  findable once the session has been processed. While a campaign is first being indexed (after an update, for example)
  Recall says it is **still learning** and searches by words only.
- On Linux with Wayland the desktop holds the hotkeys: allow them when it asks, and change them in its settings
  (see the Player Guide, Hotkeys).

## Start and end a session

- **Record**: the record button in the bar starts, pauses, resumes and stops. A recording protects the
  session: you cannot switch campaigns or hand over the role until it stops. The tray icon's **Recording** menu does
  the same without opening the window; it is there while you are in voice, and whenever a
  recording is running or paused.
- **When you stop**, your sounds, scenes and character voice end, and a split table or private talk comes back
  together. Anyone you asked to mute stays muted until they unmute. After 30 seconds a **Session over** banner
  appears above chat.
- **End Session** (on that banner, or in the tray's **Recording** menu once a recording has stopped) hangs you up at
  once and gives everyone else in voice a minute to press **Stay** before they go Offline too. There is no undo.
  **Hang Up** takes only you out; in the tray it is greyed until you stop the recording.
- **If you forget the recording**, it pauses after 30 minutes with nobody speaking, stops after 60 minutes paused,
  and never runs past 12 hours; you are told why. If it is paused and you start talking again, a **Resume recording**
  banner appears after 30 seconds. (Your server's operator can change these times.)
- **Audio is the server operator's to clean up, not yours.** The raw recordings are large, so whoever runs your server
  decides how long they are kept and clears them by a schedule (and warns you on the session before the disk runs short).
  The transcript and summaries always stay. The one thing you can delete yourself is a **short test session**: a session shorter than **30 minutes** has a bin button on its card that removes
  it, its audio and its notes for everyone. A longer session shows the button only with "Include dev builds" on (Settings → Profile → App), and
  then only works if your server's operator has put the server in dev mode; otherwise the server refuses and the operator removes it.
- The first time, **invite your players**: **Campaign → Manage → Invite someone** (or the invite button in the campaign switcher) makes one link for the whole group. Press **Copy invite message** and paste it into your group chat. If a link leaks, **Reset invite links** stops them all. Write a short description of the campaign first (the pencil next to its name): new players see it on the invite page.

## Voices and groups

- **Character voices**: pick one in the effects drawer (the wave button) or type `/voice giant`. Choices:
  normal, giant, imp, robot, demon, dragon, god, drunk, authoritative. They change only your outgoing voice.
  Echo cancellation still works with them; headphones are best.
- **Voice groups**: the left panel splits the table into rooms (a split party). Drag portraits between
  groups, or focus one and press Enter for a menu. The small tag button above a group renames it or removes it
  (its players go back to the Main Party). You are in every group.
- **Talk to one player privately**: **double-click** their portrait on the rail (double-click again, or press **End** in the banner, to stop). Only you and that player hear each other; the rest of the table cannot hear either of you, and you cannot hear the table, so there are no distractions. Chat still works. Everyone sees a banner saying what is happening, so nobody wonders why you went quiet. It is **not recorded**, and it ends by itself if either of you disconnects.
  The banner counts up how long it has run, for everyone. You or the player can end it with **End** in the banner or **Ctrl+Shift+E**. While it lasts your **sound effects are off**: the drawer dims, your character voice goes back to normal, and only the running scene carries on for the table (you can stop it, not change it).
- **Ask someone to mute**: right-click a player's portrait (or focus it and press Enter) and choose **Ask to mute** when their microphone is open: a walked-away open mic, a barking dog. It is a **request**: their app mutes and tells them it was you, and they can unmute with one click. You see "Pat is muted" when it lands, or "Pat's app did not confirm" after five seconds. You can never unmute anyone.
- **Everyone sees group changes**: when someone is moved into or out of a group, a line appears in the chat.

## Speak as a character (`/npc-say`, `/npc-do`)

`/npc-say Mother Tidewarden "The bell rings once more."` posts the line as that character, in the
same quoted serif style as `/say`, under the character's name. Put an **Elvish** (or any language from the `/say` list) before the name
to speak in it: `/npc-say Elvish Mother Tidewarden "Welcome, friend."`; the language list opens as you type, as it does for `/say`.
`/npc-do Mother Tidewarden "rings the bell"` posts an action. (The older `/npc` still works for speech, and `/npc do` for an action.) When you type `/say` or `/do`, the character forms are listed right after the plain ones: `/say` and `/do` are still you, the DM, just as for a player. The name is everything before the first quote, so names with spaces need
nothing extra (a name that starts with a language, like "Orcish Pete", needs `Common` first). **Players never see who sent it**: not in
the chat, not after a reconnect, not in History. You see a quiet "you" beside it. The recording and the summaries hear the character,
not you. It also works from the phone. Only the DM has these.

**Remembered characters (desktop app):** type `/npc-say ` or `/npc-do ` and the characters you have spoken as at this table come up, most recent first, then the people the campaign's memory has met. Keep typing to narrow them, and press Tab or Enter to pick one: it fills in the name, the language you last used for them, and the opening quote. The **X** beside a name (or Shift+Delete) forgets it. The list lives on this computer only, so the phone does not have it.

## The soundboard and scenes (the effects drawer)

- **Sounds and boards**: your own library of clips (several takes each), as big buttons: one-shot or looping.
- **Scenes**: looping beds (rain) plus random drop-ins (chains, creaks, drips, a rat), started together. **FX** (called Stingers before 0.6.7) are short effects.
- **The deck holds 8 stingers and 8 scenes** (since 0.6.1): the plus button finds any sound or scene, and once a row is full its add buttons grey out until you remove one. A new deck starts with the **Unease** board (chains, footsteps, rats, bats, rockfall, a distant shriek, a water drip, a metal scrape) for background noises that keep the table on edge. A scene you start from the picker that is not on the deck joins it with a **dashed outline** and leaves when it stops.
- **Who hears them**: players hear your sounds through the call. They are **not** recorded; the recording's timeline just notes what played (scene changes, by default).
- **The sound drawer** (since 0.6.7): **Voice** and **Scene** pickers on the left (hover for the list, click one to switch, click the lit one to stop it) with the scene volume; **FX** on the right: a search box, the FX volume, then your **Favourites** and **Recent** (the last 20 played, kept on this computer) as icon buttons. Click to play, hold to loop until you let go, right-click to favourite. **Reset** stops everything and returns your own voice.
- **The Soundboard window** (since 0.6.7): the sliders button on the drawer opens it, with tabs **FX** (search, and filters: All, Recent, Favourites, Combat, Creatures, Horror, Environment, Magic, Mood; the star favourites a sound), **Scenes** and **My sounds**. In **Scenes**, open a scene to see its layers, start or stop it, or **duplicate** it (an included scene too) to make a copy you can edit. Categories are worked out from the board and sound names, so a sound of your own may land under Environment.
- **Your own sounds** (since 0.5.4): the Soundboard window, tab **My sounds**. **Add** a clip (OGG, WAV, MP3 or
  FLAC, up to 5 MB), name it and say whether it is an effect, ambience or music. An **effect** appears under FX by
  itself (on a board called "My sounds"); ambience and music are chosen when you make a **scene**. Each sound can take
  **another take** (so a button does not repeat), be **renamed** or **deleted**. The sounds that ship with the server are
  not listed there: they are not yours to change.
- **Bulk import** with `npm run sounds:import -- --from <folder> --category ambience` (operators and DMs who run the
  repository); ask your operator.

## Handouts and loot

- **Handouts** button → add a note, pictures or a PDF. The **share** button gives it to the whole party (left-click) or to
  chosen players (right-click), and **Hide handout** takes it back: see the [Player guide](PLAYER-GUIDE.md#handouts).
  Click a handout card in the chat to read it, and the pencil to edit it.
- **Party inventory** → drop items from the SRD catalogue, roll treasure, or write your own; **give** to a
  named player, **split** coin, **remove** anything.
- **Prepare loot ahead.** `/loot prep 50gp`, `/loot prep Shortsword` (coin is `gp`, `sp`, `cp`; a bare number is gold)
  puts it on your **shelf**, the **Prepared** section at the foot of the Loot panel (and the phone's Loot tab). Players
  never see it. `/loot drop` lists the shelf, `/loot drop ember` drops the matching entry; `/loot drop 50gp` or
  `/loot drop Longsword` drops something you never prepared. A custom item's name and text can be changed as it drops
  (the pencil on the shelf); a dropped item is then like any other. The SRD lookup will not guess: if a name matches
  several items it lists them, and for a custom item use the Loot panel's **Add loot**.

## Open things from the message box

On the desktop, type `/handouts`, `/history`, `/sounds` (sound effects and voices), `/campaign` (your notes and glossary)
or `/recall the trader with the cart` (Recall, already searching) and press Enter.

## Welcome new players

Write one **welcome note** once (desktop: **Manage** tab, **Welcome**; phone: menu, **Welcome**). Saving it the first
time whispers it, as if you had typed it, to every player already at the table; each person who joins later is whispered
it on joining. Editing the note sends nothing, **Send again to everyone** repeats it on purpose, and the line shows how
many players have had it. You do not see the whispers in your own chat. **Make the welcome handout** adds the campaign's
one welcome handout (Markdown: house rules, how the table works) and its card is part of the whisper. Players always have
it pinned; it cannot be shared or hidden by hand. Deleting it asks first, and cards already sent then read "This handout
is no longer available."

## From your phone (the web app)

You can run the table's notes and schedule from `/app` too. On **Handouts**, tap
**+** (New note) to write a note with a title and Markdown text; the **Preview** switch shows what players will read.
A new note is a draft only you can see, unless you switch on **Show it to the table now**. Open any handout to **Show**
or **Hide** it, and a note to **Edit** it; **Delete** asks you to press again. On **Sessions**, tap the calendar button
(Schedule a session) to set a title, date and time (in your phone's time zone, which the form names), a length and
optional notes; each upcoming session has **Edit** and **Cancel session**. Players are notified as usual. You can add a
picture or a map from the phone too (on **Handouts**); a PDF is added in the desktop app.

## Connection screen

**Settings → Players** shows each player's delay, jitter and loss over the last two minutes, to see who is struggling.

## Sounds from the message box

In the desktop app you don't need to open the sound drawer mid-scene:

| Type            | What it does                                                  |
| --------------- | ------------------------------------------------------------- |
| `/voice giant`  | Changes your voice. Type `/voice` and a space to see the list |
| `/voice`        | Back to your own voice                                        |
| `/scene tavern` | Starts that scene. Type `/scene` and a space to see the list  |
| `/scene`        | Stops the scene that is playing                               |
| `/sounds stop`  | Stops everything: sounds, the scene and the voice             |

During a private talk only the stops work.
