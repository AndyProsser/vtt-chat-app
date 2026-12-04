> **Status (2026-12-03): parked, not built.** Beyond CLAUDE.md §13 and §19 until Andy decides it is in scope: see ROADMAP, Future ideas, "Advanced audio, parked". The built audio is in [AUDIO-MIXER.md](../AUDIO-MIXER.md) and [DM-VOICE-EFFECT.md](../DM-VOICE-EFFECT.md).

# VTT Chat Audio Platform Architecture (V2)

## Event-Driven, Data-Driven Audio Storytelling Engine

Version: 2.0
Audience: Claude Code, Developers, Architects

---

# Executive Summary

VTT Chat should evolve from a collection of audio features into a unified storytelling platform.

The architecture should be built around a single abstraction:

Audio Asset -> Trigger -> Audio Event -> Execution Engine

Everything becomes data:

- Voice Presets
- Scenes
- Sound Effects
- Triggers
- Macros
- Command Execution
- Future AI-generated content

The Rust DSP engine remains responsible for audio processing while all content definitions become data-driven.

---

# Architectural Goals

1. Simplicity for DMs
2. Extensibility for Power Users
3. No-code trigger creation
4. Community content packs
5. User uploaded assets
6. Runtime configuration
7. Low-latency execution
8. Offline self-hosted deployment
9. PostgreSQL-first architecture
10. Future AI-assisted content generation

---

# Core Architecture

```text
Audio Assets
      |
      v
Metadata Index
      |
      v
Triggers
      |
      v
Audio Events
      |
      v
Execution Engine
      |
      +---- Voice Engine
      +---- Scene Engine
      +---- FX Engine
      +---- Macro Engine
      |
      v
Audio Mixer
      |
      v
Output
```

---

# Domain Model

## AudioAsset

Represents any playable audio resource.

```json
{
  "id": "rats_01",
  "name": "Rats",
  "source": "builtin",
  "file": "rats_01.ogg",
  "tags": ["creature", "unease", "dungeon"],
  "category": "creature",
  "duration_ms": 4300
}
```

---

## VoicePreset

```json
{
  "id": "dragon",
  "name": "Dragon",
  "pipeline": [{ "type": "pitch", "ratio": 0.7 }, { "type": "growl", "hz": 28 }, { "type": "echo" }]
}
```

Supported DSP types:

- pitch
- echo
- reverb
- distortion
- growl
- ring_mod
- compressor
- lowpass
- highpass
- layer
- wobble

---

## Scene

A scene is a collection of looping layers.

```json
{
  "id": "dungeon",
  "name": "Dungeon",
  "layers": ["dungeon_ambience", "dripping_water", "distant_wind"]
}
```

---

## Trigger

Core storytelling primitive.

```json
{
  "id": "dungeon_entrance",
  "name": "Dungeon Entrance",
  "actions": []
}
```

All soundboard buttons execute triggers.

---

## Macro

A macro orchestrates multiple triggers.

```json
{
  "id": "boss_reveal",
  "steps": ["horn", "crowd_panic", "dragon_roar"]
}
```

---

# Audio Event Schema

## Example Events

```json
{ "type":"play_sound" }
{ "type":"stop_sound" }
{ "type":"switch_voice" }
{ "type":"switch_scene" }
{ "type":"delay" }
{ "type":"random" }
{ "type":"parallel" }
```

---

# Event Execution Engine

Execution engine responsibilities:

- Queue management
- Delay scheduling
- Parallel execution
- Scene transitions
- Volume automation
- Voice switching
- Random selection
- Interruption handling

The execution engine must be stateless with respect to content and stateful only with respect to currently running sessions.

---

# Runtime State Model

```json
{
  "active_voice": "dragon",
  "active_scene": "dungeon",
  "scene_volume": 0.65,
  "fx_volume": 0.5,
  "running_triggers": []
}
```

---

# PostgreSQL Schema

Core tables:

```text
assets
voices
scenes
triggers
trigger_actions
macros
macro_steps
favorites
recent_items
user_assets
```

User-generated content should be stored separately from built-in content.

---

# Search Architecture

Single searchable index.

Indexed entities:

- Assets
- Scenes
- Voices
- Triggers
- Macros

Search powers:

- Search box
- Command autocomplete
- Trigger editor
- Asset picker

---

# Command System

Commands become thin wrappers over triggers.

```text
/voice dragon
/scene dungeon
/fx rats
/trigger dungeon_entrance
/macro boss_reveal
```

No separate execution paths.

---

# React Architecture

Suggested components:

```text
AudioPanel
 ├── VoiceSelector
 ├── SceneSelector
 ├── SearchBar
 ├── CategoryTabs
 ├── TriggerGrid
 ├── QuickSlots
 ├── VolumeControls
 └── TriggerEditor
```

State management:

- Zustand preferred
- TanStack Query for server state

---

# Trigger Editor V2

Design goals:

- Timeline based
- Drag-and-drop
- Visual
- No scripting required

Actions available on timeline:

- Play Sound
- Delay
- Switch Voice
- Start Scene
- Fade Scene
- Trigger Trigger
- Random Choice

---

# Content Packs

Support installable packs.

Structure:

```text
pack.json
voices/
scenes/
sounds/
triggers/
art/
```

Examples:

- Fantasy Pack
- Horror Pack
- Cyberpunk Pack
- Sci-Fi Pack

---

# AI Readiness

Future AI systems should not interact directly with audio.

They should only generate:

- Assets metadata
- Triggers
- Scene definitions
- Macros

All execution remains inside the Audio Event Engine.

---

# UX Principles

Voice and Scene are state.

FX and Triggers are actions.

Screen priority:

1. FX / Triggers
2. Search
3. Scene Control
4. Voice Control

The majority of available UI space should be dedicated to triggering storytelling moments.

---

# Final Rule

Never add feature-specific execution logic.

Every new capability must be expressible as:

```text
Asset
 -> Trigger
 -> Audio Event
 -> Execution Engine
```

If a feature cannot fit that model, the model should be expanded before implementation.
