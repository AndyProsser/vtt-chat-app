> **Status (2026-12-03): partly built, the rest parked.** Task 1 (voice presets as data, not a hard-coded enum) is built (0.6.6 and 0.6.7: the presets are data files, see [ROADMAP 0.6.7 item 9](../../tracker/0.6.3-TO-0.7.1-ROADMAP-DETAIL.md#067-the-tables-layout-built-tagged-2026-12-02-no-wire-change)). Tasks 2 to 12 (the event engine, triggers, macros, metadata) are parked with [AUDIO-PLATFORM-ARCHITECTURE.md](AUDIO-PLATFORM-ARCHITECTURE.md): see ROADMAP, Future ideas, "Advanced audio, parked".

# Claude Code Task Specification

## VTT Chat Audio System Modernization & Data-Driven Architecture

### Overview

VTT Chat currently supports:

- Voice Effects
- Scenes
- Sound Effects (Stingers)
- Scene Editor
- Chat Commands

Current implementation is largely hard-coded.

The goal is to evolve this into a unified, data-driven system that remains simple for users while becoming extensible for power users.

**Primary Design Principle**

> Simplicity in UX, flexibility in architecture.

The UI should feel simpler as the system becomes more powerful.

---

# Task 1: Replace Hard-Coded Voice Enum With Data-Driven Voice Presets

## Current State

Voice effects are defined as Rust enum variants:

```rust
enum Voice {
    Normal,
    Giant,
    Imp,
    Demon,
    Dragon,
    God,
    Drunk,
    Authoritative,
}
```

## Goal

Implement data-driven voice presets.

### Proposed Structure

```json
{
  "id": "dragon",
  "name": "Dragon",
  "description": "Ancient dragon voice",
  "pipeline": [
    { "type": "pitch", "ratio": 0.5 },
    { "type": "growl", "frequency": 28, "depth": 0.35 },
    { "type": "distortion", "drive": 2.0 },
    { "type": "echo", "delay_ms": 70, "feedback": 0.4, "mix": 0.35 }
  ]
}
```

### Acceptance Criteria

- Built-in voices become preset files
- Voice engine loads presets at startup
- Presets can be added without recompiling
- Current voices are migrated to preset definitions

---

# Task 2: Create Unified Audio Event Engine

All audio operations become Audio Events.

Examples:

```json
{ "type": "switch_voice", "voice": "dragon" }
{ "type": "switch_scene", "scene": "dungeon" }
{ "type": "play_sound", "sound": "door_slam" }
```

Everything should execute through a single engine.

---

# Task 3: Introduce Trigger Model

A Trigger is a collection of Audio Events.

### Simple Trigger

```json
{
  "id": "door_slam",
  "actions": [{ "type": "play_sound", "sound": "door_slam" }]
}
```

### Complex Trigger

```json
{
  "id": "dungeon_entrance",
  "actions": [
    { "type": "play_sound", "sound": "gate_open" },
    { "type": "delay", "duration_ms": 1000 },
    { "type": "play_sound", "sound": "bats" },
    { "type": "fade_scene", "scene": "dungeon", "duration_ms": 5000 }
  ]
}
```

Acceptance Criteria:

- Single sounds are triggers
- Complex sequences are triggers
- Trigger execution uses Audio Event Engine

---

# Task 4: Scene Refactor

Scenes become trigger-driven rather than special-case functionality.

Example:

```json
{
  "id": "dungeon_scene",
  "loop": true,
  "layers": ["dungeon_ambience", "distant_drips", "low_wind"]
}
```

---

# Task 5: Add Randomized Event Support

Support:

- Random selection
- Weighted random selection
- Random delay ranges

Example:

```json
{
  "type": "random",
  "choices": ["rat_squeak_1", "rat_squeak_2", "rat_squeak_3"]
}
```

---

# Task 6: Expand Scene Editor Into Trigger Editor

Goals:

- Timeline based
- Visual editing
- No scripting required

Example:

```text
0.0  Gate Opens
1.0  Bat Swarm
3.0  Stone Grind
5.0  Fade Scene
```

Supported Actions:

- Play Sound
- Delay
- Random Choice
- Switch Voice
- Start Scene
- Stop Scene
- Fade Scene
- Trigger Another Trigger

---

# Task 7: Create Macro Layer

Trigger = Simple storytelling element.

Macro = Power-user automation.

Macros should be composed from triggers rather than bypassing the trigger system.

---

# Task 8: Audio Asset Metadata System

Schema:

```json
{
  "id": "rats_01",
  "name": "Rats",
  "tags": ["creature", "unease", "dungeon"],
  "category": "creature",
  "favorite": false,
  "source": "builtin"
}
```

Must support:

- Built-in assets
- User uploads
- Asset packs

---

# Task 9: Search-First Asset Discovery

Search indexes:

- Voices
- Scenes
- Sounds
- Triggers
- Macros
- User uploaded assets

Search becomes a primary interaction model.

---

# Task 10: Audio Command Integration

All commands use the shared Audio Event Engine.

Examples:

```text
/voice dragon
/scene dungeon
/fx rats
/trigger boss_intro
/macro dragon_arrival
```

Autocomplete should use the same metadata/search index.

---

# Task 11: Future-Proof Voice Preset Architecture

Keep the Rust DSP engine.

Make presets data-driven.

Supported effect types:

```text
pitch
echo
distortion
lowpass
ring_mod
growl
wobble
compressor
layer
```

Future voices should be configurable rather than requiring Rust changes.

Examples:

- Ghost
- Lich
- Ancient Wizard
- Fey
- Undead King
- Hive Mind
- Celestial

---

# Task 12: UX Refactor

## Voice

Compact state selector:

```text
🎤 Dragon ▼
```

## Scene

Compact state selector:

```text
🏰 Dungeon ▼
```

## FX Area

Primary screen real estate.

Components:

- Search
- Categories
- Recent
- Favorites
- Triggers
- Sounds

Categories:

```text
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

---

# Final Architectural Rule

Treat this as a platform refactor, not a UI enhancement.

Target architecture:

```text
Audio Asset
       ↓
    Trigger
       ↓
  Audio Event
       ↓
 Execution Engine
```

Voice presets, scenes, stingers, macros and command execution should become different views of the same underlying event-driven system.
