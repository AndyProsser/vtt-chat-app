# DM voice effect — design note (open, needs a decision)

> **Update 2026-11-09:** the premise below ("WebRTC's APM is not exposed") turned out to be wrong, and the new mixer engine ([AUDIO-MIXER.md](AUDIO-MIXER.md)) keeps echo cancellation on while a character voice is active. With that engine the echo-cancellation trade-off below no longer applies; it still applies on the platform engine.

**Status:** built 2026-11-08 as **option 1** (Andy: yes, accepted the echo-cancellation trade-off, will test).
The DSP is unit-tested; the capture path starts and releases the real microphone on the dev box; **nobody
has listened to it yet, and latency/CPU on a live call are unmeasured.** See "As built" at the end.

## What is wanted

The DM picks a "voice" (giant, spirit, demon, robot…) in the main window; their voice changes for
everyone, live. Rust owns audio, so the effect runs in Rust.

## Why it is not a small change

Today the microphone is `PlatformAudio`: WebRTC's own audio device module captures, applies **echo
cancellation, noise suppression and gain control**, and feeds the track
(`rust-livekit/src/lib.rs`, `join_once`). There is **no access to the samples** on that path, so an
effect cannot be inserted into it.

LiveKit does offer the alternative: a `NativeAudioSource` (`libwebrtc::audio_source`) that we feed
with our own frames through `capture_frame`. Using it means **we capture the microphone ourselves**
(cpal, already a dependency for the soundboard), run the effect, and push 10 ms frames.

## The trade-offs

| Concern                    | Effect on the DM's path                                                                                                                                                |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Echo cancellation, noise   | **Lost** unless re-added (WebRTC's APM is not exposed by the Rust SDK as far as I found); open-mic tables with speakers need it. Headphones largely avoid the problem. |
| "Mute releases the device" | Still achievable: stop our own cpal stream. Unmute latency must be re-measured (AUDIO-SPIKE-RESULTS.md).                                                               |
| Latency                    | Capture buffer + one DSP block + the source queue; a pitch/formant shifter needs ~20–40 ms of look-ahead on top of today's. Budget to be measured on the dev box.      |
| CPU                        | A phase-vocoder or granular shifter is a few percent of one core per 48 kHz mono stream; fine for one DM.                                                              |
| Players                    | Unchanged: only the DM's published track differs. Normal voice is the same code path with the effect off.                                                              |

## Options

1. **DM-only own-capture path (recommended if wanted):** the DM's client switches to
   `NativeAudioSource` + cpal only while an effect is selected; with "Normal" it keeps the WebRTC path
   and its echo cancellation. The AEC loss then applies only while a character voice is on.
2. **Always own-capture for everyone:** one code path, but every player loses WebRTC's AEC. Not recommended.
3. **Server-side effect:** the server transforms the DM's track before it reaches players. Adds server
   CPU and latency, and breaks "recording is per speaker, unaltered". Not recommended.

## Decisions needed from Andy

- Is **DM-only, effect-only own-capture (option 1)** acceptable, i.e. echo cancellation is off while a
  character voice is active (headphones advised)?
- Which voices first? A small, honest set is easier than many: pitch down ("giant"), pitch up,
  robot (ring modulation), and a whisper/breath ("spirit").
- Should recordings capture the **processed** voice (what players heard) or the **raw** one? Raw is
  better for transcription; processed matches the table.

## Plan once decided

Pure-Rust DSP module with unit tests on synthetic tones (pitch ratio, no clipping, silence in →
silence out) → own-capture path behind the effect selection → latency/CPU measurement on a real
device → then the picker (`/voice` and the drawer button) is enabled. The UI stays hidden until it
works.

## As built

- **Voices:** normal, giant (×0.72), imp (×1.4), robot (70 Hz ring modulator), demon (×0.6 into soft clipping), plus four added 2026-11-09:
  - **dragon** — ×0.5, a 28 Hz amplitude "growl", soft clipping and a 70 ms echo.
  - **god** — the voice at ×0.8 with a second octave-down voice (×0.5) under it, in a 95 ms echo "hall". Two shifters, so it costs about twice the CPU of giant.
  - **drunk** — a 0.9 Hz swaying delay (±9 ms around 14 ms, about ±100 cents of wobble) through a 3.2 kHz low-pass for a slurred, dull tone.
  - **authoritative** — ×0.9, pushed into a soft limiter so quiet and loud speech sit closer, with a short 32 ms room.

  **These four are tuned by calculation and tests on synthetic tones, not by ear** (tests check pitch, layering, wobble and that nothing clips). The numbers are the knobs to turn once someone has listened. They live in `rust-livekit/voices.json` (since 0.6.7), not in code: see "Voices are data" below.
  Pure DSP in `rust-livekit/src/voice_fx/` (dual-tap pitch shifter; algorithmic delay 16–21 ms, i.e. half the
  window), tested on synthetic tones for pitch, sidebands, range and silence.

- **Two paths, never both open** (`voice_fx/plan.rs`, tested): the normal voice keeps WebRTC's capture and
  its echo cancellation; a character voice stops that capture, starts ours (cpal → 48 kHz mono → effect →
  `NativeAudioSource`) and unmutes a second published track, `voice-fx`. Mute stops both and releases the
  device. A rejoin republishes the track and keeps the voice. If our microphone cannot start the app falls
  back to the normal voice rather than leaving the DM silent.
- **Recordings hold the processed voice.** The mixer engine is the default, and there the effect is applied inside the one capture chain before publish (`engine/capture.rs`), so the `microphone` track the recorder copies already carries it. On the platform path the effect rides its own `voice-fx` track, which is recorded too. There is no raw-microphone archive: the archive is what the table heard, and Whisper transcribes that. **Decided 2026-12-14 (Andy, after the outside review raised it): keep it.** A raw copy would mean a third, private track and twice the disk, for a cleaner transcript that has not been the step that failed; adding it stays available if a real table's transcription turns out to suffer.
- **UI:** the DM's Effects drawer has a Voice row; `/voice <name>`; resets to normal when voice is left.
- **To test (needs a person):** is it intelligible and not robotic-glitchy at speaking pace; does the table
  hear it (run `npm run dev:mock`, join as the DM, and listen on a second client); latency feel; CPU while
  talking; echo with speakers vs headphones; switching voices mid-sentence.

## Voices are data (0.6.7)

Every character voice, and every tone preset (docs/architecture/AUDIO-MIXER.md, "Voice tone"), is defined in
[`tauri-client/rust-livekit/voices.json`](../../tauri-client/rust-livekit/voices.json), embedded in the build with
`include_str!`. **Why:** the numbers used to be spread over `match` arms in Rust and three lists in the panels, so a
tweak meant finding all of them, and the panels could drift from the app. Now there is one table, the app validates
it once (`catalog.rs`; a bad file fails the tests and would panic at first use rather than play wrongly), and the
panels ask the app for the list (the `voice_catalog` command) instead of keeping a copy.

A character voice is a **chain of stages** applied in the order listed:

| Stage      | Numbers                                | What it does                                                 |
| ---------- | -------------------------------------- | ------------------------------------------------------------ |
| `pitch`    | `ratio`, `window`                      | Shifts the voice (below 1 is lower). Must be first.          |
| `layer`    | `ratio`, `window`, `main_gain`, `gain` | A second shifted copy mixed under the first. Right after it. |
| `ring`     | `hz`, `dry`                            | Ring modulator; `dry` is how much plain voice stays in.      |
| `growl`    | `hz`, `depth`                          | Multiplies by a slow rumble.                                 |
| `drive`    | `amount`                               | Pushes into a soft clipper.                                  |
| `wobble`   | `rate_hz`, `base_ms`, `depth_ms`       | A swaying delay (pitch wobble).                              |
| `low_pass` | `hz`                                   | Dulls the top.                                               |
| `echo`     | `ms`, `feedback`, `mix`                | A delay with feedback.                                       |
| `ceiling`  | none                                   | A soft ceiling so nothing passes full scale.                 |

Each voice also has a `name` (the id; lowercase), a `label`, an `icon` (a lucide icon name the panels map) and a
`tip`. `normal` is always first and has no stages; every other voice has `"effect": true`, meaning it runs through
our own capture without echo cancellation. A tone preset has `bands` (`low_shelf`, `high_shelf`, `peak`) and a
`compressor`; `off` is first and empty, and exactly one tone is `"default": true`.

**What did not move:** the DSP (`voice_fx/dsp.rs`, `pitch.rs`, the biquads and compressor in `voice_tone.rs`) and the
meaning of every number. The move was proved sample for sample: a fixed test signal through all nine voices and four
tones (output and latency) produced identical results before and after. To add a voice, add an entry to the file (and
an icon to `panels-ui/src/components/voiceInfo.ts` if it needs a new glyph); no Rust or TypeScript list to extend.
