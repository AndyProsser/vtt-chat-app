> **Status (2026-12-03): partly built, the rest parked.** The drawer, the Soundboard settings window with search and categories, favourites and recent are built (0.6.7); hot slots are stored by the 0.7.0 server but have no screen yet; how they work today is in [TABLE-FEATURES.md](../TABLE-FEATURES.md). The trigger, macro and timeline ideas are parked, not scheduled: see ROADMAP, Future ideas, "Advanced audio, parked".

# VTT Chat Audio System UX & Interaction Design Specification

## Version 1.0

### Purpose

This document defines the UX, interaction model, and feature architecture for the VTT Chat Audio System.

The primary design goal is:

> **Enable a Dungeon Master to create immersive storytelling moments with minimal effort and minimal screen space.**

The system is intended to complement tools such as:

- D&D Beyond
- Roll20
- Foundry VTT
- Owlbear Rodeo
- Physical tabletop sessions

The Audio System should feel like a lightweight storytelling assistant rather than a traditional DAW or sound mixing application.

---

# Core Design Principles

## 1\. Storytelling First

DMs rarely think:

> "I need Sound \#37"

DMs think:

> "I want this room to feel creepy."

or

> "I want a dramatic boss introduction."

The UI should support narrative intent, not audio engineering workflows.

---

## 2\. Simplicity Over Power

Advanced functionality should exist.

Advanced functionality should not dominate the UI.

Most users should be able to:

- Select a voice
- Select a scene
- Trigger sounds

within seconds of opening the app.

---

## 3\. State vs Action

The system contains three fundamentally different concepts.

### State

State remains active.

Examples:

- Voice Effects
- Scenes

### Actions

Actions occur immediately then complete.

Examples:

- Door Slam
- Sword Clash
- Monster Growl

### Sequences

Sequences perform multiple actions.

Examples:

- Dungeon Entrance
- Dragon Arrival
- Boss Introduction

---

## UX Model

### Voice = State

Voice effects are mutually exclusive.

Only one voice preset may be active at a time.

Examples:

```PlainText
Normal
Ghost
Dragon
King
Demon
Ancient One
Voice of God
```

### Recommended UI

```PlainText
🎤 Ghost ▼
```

Hover or click:

```PlainText
Voice Presets
-------------------
✓ Ghost

Normal
Dragon
King
Demon
Ancient One
```

Selecting a preset immediately activates it.

Selecting the active preset again disables it.

---

### Scene = State

Scenes provide ambient loops, music and environmental effects.

Only one scene may be active at a time.

Examples:

```PlainText
Tavern
Forest
Dungeon
Battle
Boss Battle
Village
Undercity
```

### Recommended UI

```PlainText
🏰 Dungeon ▼
```

Hover or click:

```PlainText
Scenes
---------------
✓ Dungeon

Forest
Tavern
Battle
Boss Battle
```

---

## Scene Volume

Scene volume is frequently adjusted.

Volume should be located alongside the scene selector.

Example:

```PlainText
🏰 Dungeon

Scene Volume
────────────○
```

or

```PlainText
🏰 Dungeon 65%
```

---

# FX System

The FX area is the primary user interaction area.

It should occupy approximately 70\-80% of available space.

---

## Search

Desktop users are comfortable with search.

Provide a dedicated search bar.

```PlainText
🔍 Search sounds...
```

Search should filter:

- Stingers
- Triggers
- User uploaded content

Search should be instant.

---

## Categories

Provide lightweight tab filtering.

Recommended categories:

```PlainText
★ Favs
⏱ Recent
⚡ Triggers
⚔ Combat
👹 Creatures
☠ Horror
🏰 Environment
✨ Magic
🎭 Mood
```

Categories should be configurable from metadata.

---

## Favorites

Favorite sounds are user\-defined.

Usage:

### Play

Left click.

### Favorite

Right click.

or

```PlainText
⭐ Add to Favorites
```

from context menu.

---

## Recent

Automatically populated.

Stores:

- Last played sounds
- Last triggered sequences
- Last user uploaded sounds

Recommended limit:

```PlainText
20 items
```

This becomes one of the most frequently used categories during play.

---

# Trigger System

## Motivation

A trigger represents an intentional storytelling moment.

Rather than:

```PlainText
Play Door Slam
```

A user may wish to trigger:

```PlainText
Dungeon Entrance
```

which performs multiple audio events.

---

## Trigger Examples

### Simple Trigger

```Yaml
Door Slam
```

Actions:

```Yaml
play: door_slam
```

---

### Complex Trigger

Dungeon Entrance

```Yaml
- play: iron_gate_open

- delay: 1000

- play: bats_swarm

- delay: 2500

- play: stone_grind

- fade_scene:
    scene: dungeon
    duration: 4s
```

The DM sees only:

```PlainText
🏰 Dungeon Entrance
```

---

# Trigger Editor

The existing Scene Editor should be expanded into a more general Trigger Editor.

Goals:

- Simple
- Visual
- Timeline\-based
- No scripting required

---

## Suggested UI

```PlainText
Dungeon Entrance

0.0s   Iron Gate Open
1.0s   Bats Swarm
3.5s   Stone Grind
5.0s   Fade Scene: Dungeon
```

Users should be able to:

- Add Action
- Reorder Action
- Set Delay
- Configure Fade Duration

without writing code.

---

# Trigger Actions

## Supported Actions

### Audio

```Yaml
play_sound
stop_sound
pause_sound
resume_sound
loop_sound
fade_sound
set_volume
```

### Scene

```Yaml
start_scene
stop_scene
switch_scene
fade_scene
set_scene_volume
```

### Voice

```Yaml
enable_voice
disable_voice
switch_voice
```

### Timing

```Yaml
delay
wait_for_completion
```

### Control

```Yaml
random
repeat
parallel
```

---

# Randomization

Randomness is critical for long campaigns.

It reduces repetition fatigue.

---

## Example

```Yaml
random:
  - rat_squeak_01
  - rat_squeak_02
  - rat_squeak_03
  - rat_squeak_04
```

---

## Example

Dungeon Atmosphere

```Yaml
repeat:
  every: 45-90 seconds

random:
  - distant_chain
  - wind_howl
  - stone_creak
  - rat_squeak
```

Result:

Every dungeon visit feels slightly different.

---

# Macro System

Triggers are user\-facing.

Macros are power\-user facing.

---

## Trigger

Simple.

Narrative.

```PlainText
Dragon Arrival
```

---

## Macro

Potentially complex.

May contain:

- Multiple triggers
- Scene changes
- Voice changes
- Randomization
- Loops
- Branching actions

---

## Example

Boss Reveal

```Yaml
play horn

delay 2s

play crowd_panic

delay 3s

play dragon_roar

fade scene battle_boss 8s

enable voice ancient_dragon
```

---

# Unified Command System

The chat command system already exists.

All audio actions should be accessible via commands.

---

## Voice Commands

```PlainText
/voice ghost

/voice dragon

/voice off
```

---

## Scene Commands

```PlainText
/scene dungeon

/scene tavern

/scene stop
```

---

## FX Commands

```PlainText
/fx rats

/fx sword_clash

/fx growl
```

---

## Trigger Commands

```PlainText
/trigger dungeon_entrance

/trigger dragon_arrival

/trigger boss_intro
```

---

## Search\-Based Execution

Autocomplete should support:

- Sounds
- Scenes
- Voices
- Triggers
- User uploaded content

Example:

```PlainText
/tri
```

Autocomplete:

```PlainText
trigger boss_intro
trigger dragon_arrival
trigger dungeon_entrance
```

---

# User Uploaded Content

## Requirement

Users must be able to import custom audio assets.

This is a critical feature.

Many DMs have extensive custom libraries.

---

## Supported Types

Minimum:

```PlainText
MP3
WAV
OGG
FLAC
```

---

## Metadata

Users should be able to assign:

```PlainText
Name
Category
Tags
Description
Favorite
```

---

## Auto Categorization

Optional future feature:

Extract metadata and suggest:

```PlainText
Combat
Creature
Environment
Magic
```

using filename analysis and/or AI assistance.

---

# Quick Access Area

Instead of simple favorites, support user\-defined hot slots.

Example:

```PlainText
[1] Growl
[2] Rats
[3] Door Slam
[4] Sword Clash
[5] Dragon Roar
```

Keyboard activation:

```PlainText
1
2
3
4
5
```

or

```PlainText
Ctrl+1

Ctrl+2
```

configurable.

---

# Recommended Layout

```PlainText
+------------------------------------------------+

🎤 Ghost ▼

🏰 Dungeon ▼

Scene Volume  ─────────○──

+------------------------------------------------+

🔍 Search Sounds...

★ Favs
⏱ Recent
⚡ Triggers
⚔ Combat
👹 Creatures
☠ Horror
🏰 Environment
✨ Magic

+------------------------------------------------+

[ Dungeon Entrance ]
[ Dragon Arrival ]
[ Boss Intro ]
[ Ambush ]

+------------------------------------------------+

[ Door Slam ]
[ Rats ]
[ Growl ]
[ Sword Clash ]
[ Arrow ]
[ Stone Grind ]

+------------------------------------------------+

[1 Growl] [2 Rats] [3 Clash]

FX Volume ─────────○──

+------------------------------------------------+
```

---

# Key Architectural Decision

The system should internally treat everything as a Trigger.

Examples:

```PlainText
Door Slam
```

is a Trigger.

```PlainText
Dragon Arrival
```

is a Trigger.

```PlainText
Boss Reveal Sequence
```

is a Trigger.

The difference is merely complexity.

This creates a unified execution engine that powers:

- Single sounds
- Scenes
- Voice changes
- Sequences
- Macros
- Command execution

A single architecture greatly simplifies future expansion while keeping the user experience minimal and approachable.
