# The mixer engine: our own capture and playback

**Status:** built and wired into calls (2026-11-09), and **the default since 0.5.2** (decided by Andy, 2026-11-17, after using it on Linux and Windows: "much more control", at the cost of some CPU and of the device's own hardware echo handling). Unit-tested without a sound card, and live-tested against a dev LiveKit server (remote voice reaches the playout mixer, the processed microphone reaches another participant, mute and leave work). The platform audio path is kept as the fallback.

**To go back to the platform path:** Settings → Audio → "Compatibility audio", then leave and join voice again. Or start the app with `VTT_AUDIO_BACKEND=platform`, which overrides the setting for that run. If the mixer cannot open the sound card when a call starts, the app joins on the platform path by itself for that call and logs why.

**What you get with it:** a microphone volume with a real level meter (Settings, and the meter in the main window), a volume slider for each person (their hover card), echo cancellation that still works while a character voice is on, and the soundboard monitor and recording cues playing through the same mixer so the canceller knows about them.

## Why

Today WebRTC's `PlatformAudio` owns the sound card: it captures the microphone, plays every remote voice, and runs echo cancellation between the two. That is simple and echo-safe for plain voice, but it is a closed box:

| Want                                                                                   | Why the platform path cannot                                                                                          |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Echo cancellation for the DM's **character voices**                                    | The effect path captures the microphone itself, so WebRTC never sees what was played: AEC is off while a voice is on. |
| Echo cancellation for **sound we play ourselves** (soundboard monitor, recording cues) | These use a second output stream WebRTC cannot see, so the microphone hears them and nothing cancels them.            |
| **Per-player volume**                                                                  | No playout volume API in the SDK (checked in 0.10.1's source).                                                        |
| **Microphone gain** and a **real level meter**                                         | No capture gain or level API on that path.                                                                            |

All four come from the same thing: if one piece of our code owns both the input and the output, it can tell the echo canceller exactly what left the speakers.

## The finding that makes it practical

The earlier note ([DM-VOICE-EFFECT.md](DM-VOICE-EFFECT.md)) assumed WebRTC's audio processing was not exposed to Rust. It is: the SDK's WebRTC crate ships `AudioProcessingModule` (echo cancellation, noise suppression, high-pass, gain control) taking plain 10 ms blocks, plus an `AudioMixer` and a resampler. So our own engine keeps WebRTC's AEC3, with the speaker reference supplied by us.

Proof, headless (`engine/processing.rs` tests): a talker plays through a simulated room (50 ms delay, half level) into the microphone; with the canceller on, the echo drops **45.8 dB** after a few seconds; with it off, it stays; and a second person speaking next to the microphone is not silenced. The room is ideal, so a real one will do worse; the point is that the mechanism works in our build.

## Shape

```mermaid
flowchart LR
  subgraph In[Capture]
    MIC[cpal input] --> G[mic gain] --> CL[APM clean, RNNoise, tone] --> LV[level meter] --> FX[character voice]
  end
  FX --> SRC[NativeAudioSource] --> LK((LiveKit room))
  LK --> RS[NativeAudioStream per remote track]
  subgraph Out[Playback]
    RS --> PM[playout mixer: per-player gain]
    CUE[recording cues] --> PM
    MON[DM soundboard monitor] --> PM
    PM --> REF[APM played: the reference]
    PM --> SPK[cpal output]
  end
  REF -.-> CL
```

- **One 48 kHz mono, 10 ms world** inside the engine (what WebRTC wants). Device rates and channel counts are converted at the edges only.
- **Layers, each testable without hardware:** `processing` (APM wrapper), `playout` (the mixer: streams, gains, limiter), `capture` (gain, meter, voice, cleaning), `io` (cpal behind small traits, with fakes for tests), then the LiveKit wiring.
- **Mute still releases the microphone** (stop the input stream), as now.
- **The soundboard track and the cues** keep working as they do; their local monitor simply plays _through_ the playout mixer, so the canceller knows about it.

## Decisions and why

- **Default, with the platform path kept as a fallback (2026-11-17).** The mixer was opt-in until it had been listened to; it has now been used on Linux and Windows and is the default. The platform path stays, behind "Compatibility audio", for two reasons: it is the only way out for a sound card or driver the mixer handles badly (Bluetooth and USB headsets are still unmeasured), and keeping it costs almost nothing, because it is the SDK's own code. It can be removed once a few real sessions have gone by without anyone needing it. What the platform path has that the mixer lacks: the device's or the system's own echo handling, and a little less CPU.
- **A saved choice wins over the default.** `audio.json` with no `engine` (every install before 0.5.2 that never touched the switch) means the mixer; only an explicit `"platform"` selects the platform path. Someone who tried the experimental engine and switched it off again stays on the platform path until they switch back.
- **WebRTC's own processing, not a new canceller.** Writing AEC is out of scope for a homelab app; AEC3 is the one browsers use.
- **Delay is estimated, then trimmed.** The canceller is told the output-plus-input latency; a wrong value slows convergence rather than breaking it. Measured on the dev PC, not guessed.
- **No hardware AEC.** The platform path can use a device's built-in canceller where one exists. The mixer does not. Cost: a few percent of one core for AEC3.
- **Clock drift** between the microphone and speakers (separate devices have separate clocks) is handled by the canceller up to a point; the playout buffer absorbs the rest by dropping or repeating a block, never growing without bound.

## How the pieces map to the code

`rust-livekit/src/engine/`: `processing` (APM wrapper), `playout` (the mixer), `capture` (gain, cleaning, meter, then the voice), `rate` (streaming resampler), `duplex` (the two sound-card callbacks as plain functions), `io` (cpal), `mixer_audio` (LiveKit glue), `local` (cues and the soundboard monitor routed into the mixer). `LiveKitClient::connect_with_backend` picks the engine; the app stores the choice in `audio.json` (with microphone volume and each person's volume).

Order inside the microphone path is gain, **cleaning** (WebRTC's echo cancellation, noise suppression and auto gain, then RNNoise and the voice tone), the level meter, **then the character voice** (`engine/capture.rs`). The reverse would pitch-shift the echo and the canceller could no longer recognise it. The one exception is the platform engine's character-voice capture, which applies the effect to its own microphone stream (`voice_fx/capture.rs`); the mixer path is the default.

## Sound card library: cpal 0.18

Decided 2026-11-09 after comparing cpal with cubeb-rs (no evidence favoured cubeb; LiveKit's own
`local_audio` example also uses cpal, with a simpler shape than ours: one mutex-guarded sample queue
as the "mixer", a fixed 50 ms echo delay guess, and the reference signal sent over a channel).
We moved from 0.15 to 0.18.2 for the Windows fixes (USB headset mics, default-device recovery) and
stable device ids. The PipeWire, PulseAudio and JACK backends are opt-in cargo features and are
**not** enabled yet (to play with later, on the dev PC): Linux goes through ALSA (which PipeWire serves). Enabling them means adding `features = ["pipewire"]` (or `pulseaudio`, `jack`) to cpal in `rust-livekit/Cargo.toml`, installing the matching dev libraries in the Docker image and CI, and choosing the host at startup instead of `default_host()`. The device list is cached for
5 seconds because repeated enumeration leaks on some Windows backends (cpal#802). Device ids are
still device names, so saved choices keep working.

## Background-noise filter: RNNoise (built 2026-11-10)

RNNoise, as the pure-Rust `nnnoiseless` crate (BSD-3, no native library, a few hundred KB of model weights
inside the binary, about 1% of a core), runs on the mixer engine's 10 ms blocks **after** WebRTC's echo
cancellation and **before** the character voice. The level meter reads what it leaves. Settings, Audio:

| Level    | What it does                                                                                                          | Measured on a real recording of speech*   |
| -------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Off      | Nothing (WebRTC's own noise suppression runs as before).                                                              | n/a                                       |
| Light    | 60% filtered, 40% original: gentler, keeps more of the room.                                                          | voice -2.7 dB, room -8 dB                 |
| Standard | Full RNNoise. WebRTC's noise suppression is turned off so the two do not stack.                                       | voice -0.1 dB, room -58 dB                |
| Strong   | Standard plus a **gate**: a block counts as speech only if RNNoise rates three in a row as speech; others drop 20 dB. | voice -0.1 dB, room -77 dB, typing -16 dB |

\*One public-domain sample (the JFK clip shipped with whisper.cpp) scaled to ordinary talking level, mixed with
a synthetic fan (about -34 dBFS, low-frequency noise) and synthetic key clicks. Re-run it on your own
recording: `VTT_SPEECH_RAW=speech.raw cargo test -p rust-livekit real_speech -- --ignored --nocapture`
(`VTT_DENOISE_OUT=<folder>` also writes the mixed input and each level as `.raw` to listen to).

What it is good and bad at, found while measuring:

- **Fans, air conditioning, rumble, room hiss:** very good (50 dB and more on low-frequency noise).
- **Mains hum:** RNNoise alone treats a steady tone as a voice (a 120 Hz hum passed at full strength in a
  measurement). A bank of very narrow notch filters (50 and 60 Hz and their first harmonics, about 3 Hz
  wide) now runs ahead of it, so hum drops by 30 to 80 dB at 50, 60, 100 and 120 Hz while a voice is not
  noticeably touched (real speech: -0.1 dB before, -0.2 dB after). A hum at some other pitch, or a rattle
  at a frequency outside those, is not covered.
- **White noise**, unlike any real fan, is also passed (it looks like a fricative to the network).
- **Typing and mouse clicks:** RNNoise alone only softens loud ones (a click looks like speech for a block or
  two). The **Strong** gate is what removes them, because speech keeps looking like speech and a click does
  not. The cost is 20 ms of delay, and a gate can clip a very soft word start; if Strong clips you, use
  Standard.
- **Latency:** Standard and Light add RNNoise's own block (10 ms, already inside our block size); Strong adds
  20 ms more for the look-ahead.
- The filter level is live; WebRTC's noise suppression is chosen when the call starts, so turning the
  filter on mid-call runs both until the next join. Not available on the platform engine (the SDK has no
  hook for it).
- **Not verified by ear:** the numbers above are energy measurements; only listening says how natural it
  sounds, how Strong treats quiet speech, and how it copes with a real keyboard and mouse.

## Automatic microphone volume

WebRTC's gain controller was always on; 2026-11-10 it became a setting (Settings, Audio; default on,
`autoGain` in audio.json). It is fixed when a call starts, so a change applies at the next join. It
applies to both engines. Off means the microphone-volume slider is the only gain. A noise gate with an
automatic threshold (for table noise on open mics) is deliberately separate and not built; it goes
with RNNoise (ROADMAP step 8). The level meter is green, amber from about -15 dB and red on the last
bar; the platform engine can only show on/off because the SDK exposes no level.

## Not verified (needs the dev PC)

Used by ear on Linux and Windows (2026-11-17) and judged solid. Still not measured: USB headsets and Bluetooth, latency, drift over an hour, and CPU. `docs/BUILD-STATUS.md` tracks it.

## Voice tone and bitrate (0.6.6)

**Why.** Everything in the capture chain before this subtracts: WebRTC's high-pass, echo cancellation and gain control, the hum notches, and RNNoise. On good headsets the result was clean but flat and dull, and the track was published with no bitrate chosen. Andy's first real session (2026-11-27) found richness, not echo, the most noticeable gap compared with Discord.

**What.** `engine/voice_tone.rs` (the numbers are in `rust-livekit/voices.json`, see [DM-VOICE-EFFECT.md](DM-VOICE-EFFECT.md)), after RNNoise and before the level meter and the character voice:

| Preset    | Shape (retuned 2026-11-27, deeper)                                                                                               | Compressor             |
| --------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| Off       | none                                                                                                                             | none                   |
| Natural   | low shelf +3.5 dB @160 Hz, +1.5 dB @250 Hz, +1 dB @3 kHz, high shelf +1.5 dB @7 kHz (0.8.4; was -1 dB @9 kHz)                    | 1.8:1, -22 dB, +1 dB   |
| Warm      | low shelf +5.5 dB @170 Hz, +2 dB @250 Hz, +0.5 dB @3.5 kHz, high shelf -2.5 dB @8 kHz                                            | 2.2:1, -22 dB, +1.5 dB |
| Broadcast | low shelf +5 dB @150 Hz, +1.5 dB @250 Hz, +2 dB @3.5 kHz, high shelf +2.5 dB @9 kHz (0.8.4; was +2.5 dB @3.5 kHz, +1 dB @10 kHz) | 2.5:1, -24 dB, +2.5 dB |

**First listen (dev.2, 2026-11-27):** "very crisp and clear" but Natural "quite high-pitched", all presets could be deeper, still short of Discord's richness, Broadcast best. EQ cannot change pitch, only tonal balance, so the retune moves weight down (more at 150 to 250 Hz) and takes lift off the top. The first values (low shelves at 110 to 140 Hz, +2 to +3 dB of air in Natural and Broadcast) were my estimates, not measurements.

A soft limiter sits last, so a boost can never clip. The compressor's make-up gain **fades in over the 15 dB below its threshold** and is nothing below that, so the room between words is not made louder. **Second listen (dev.3, 2026-11-27):** "a bit much reverb, maybe pushed too far". Cause: the first version switched the full make-up (+2 to +4 dB) on at 12 dB under the threshold, which lifted the room's tail with the voice. Fixed in 0.6.6 by the fade and smaller ratios and make-up; the EQ, which Andy liked, was left alone (one change at a time). Test: `the_quiet_between_words_is_not_lifted`. **Unverified by ear.** **Sender side, decided 2026-11-27:** it shapes the voice for everyone and needs one filter chain, not one per listener. Cost: a few biquads and one envelope follower per 10 ms block. A listener-side EQ is not built; add it only if headsets differ enough to matter.

**Bitrate.** `MIC_BITRATE_BPS` (128 kbps, mono since 0.8.4; 64 kbps from 0.6.6) is set on the microphone track's publish options. Before 0.6.6 it was left to the SDK.

## Bitrate, DTX and resampling (0.8.4)

**Why.** Before a real test session, Andy asked for voice "as rich as Discord or better" (2026-12-11). A review against Discord's settings found us level with an unboosted Discord channel (Opus 48 kHz mono, 64 kbps, echo cancellation, auto gain, a neural noise filter like Krisp) and three places where we were behind. Discord's default channel bitrate is 64 kbps and any server can raise it to 96 kbps ([Discord's bitrate FAQ](https://support.discord.com/hc/en-us/articles/11635925354775-Audio-Bitrate-FAQ)).

- **128 kbps on every track we publish** (microphone, soundboard, a character voice on its own track): `MIC_BITRATE_BPS` and `EFFECTS_BITRATE_BPS` in `lib.rs`. The soundboard and the character-voice track had been left to the SDK, whose default is 48 kbps. 128 kbps is what a Discord server with one boost level allows. Mono speech is close to transparent from about 96 kbps, so the step above that is headroom, chosen because the players' headsets and connections can take it (Andy, 2026-12-11). It is a ceiling: Opus spends less on quiet stretches. At most about 0.65 Mbit/s for a 5-player table. **Not done:** stereo. A microphone is one source and the whole capture chain is mono, so stereo adds nothing to a voice; stereo soundboard music would mean a stereo sound engine, a bigger change left for later. Recordings are Opus copied from these tracks, so they gain the same quality and grow with it.
- **DTX off** (`SEND_DTX`). The SDK turns Opus DTX on by default: in what it judges silence it sends almost nothing. Behind RNNoise it judged soft word starts, trailing breaths and quiet ambient music as silence. RED (redundant packets against loss) stays on.
- **A windowed-sinc resampler** (`engine/rate.rs`) instead of linear interpolation, at the mixer engine's device edges (microphone in, speakers out). Only devices that do not run at 48 kHz go through it, most often 44.1 kHz Bluetooth or USB headsets. Measured going 44.1 to 48 kHz, linear interpolation lost 1.5 dB at 10 kHz and 3 dB at 15 kHz, and added images; going down it folded high sound back in as aliasing. The sinc filter (Blackman–Harris window, 16 zero crossings, cut-off 92 % of the lower Nyquist) is flat within 0.05 dB to 17 kHz, -1.6 dB at 19 kHz, and removes what is above about 20 kHz. Cost about 36 multiply-adds per sample; delay about 0.4 ms. The platform engine is unchanged (WebRTC resamples there), and so are two side paths that still use linear interpolation: the platform engine's character-voice capture (`voice_fx/capture.rs`) and the DM's soundboard monitor (`sound/engine.rs`).

**Not measured.** Unit tests prove the resampler's level up to 17 kHz, that it removes aliasing, its timing and that chunk sizes make no difference, and the publish options are set. **Not heard:** whether 128 kbps without DTX sounds richer on real headsets, and that 128 kbps reaches the receiver (check the track's bitrate in a call).

## Thin voice: what the chain takes away, and headphones (0.8.4)

**Why.** Andy, 2026-12-11: the early table tests sounded "really thin, like a cheap 1980s car radio". `examples/voice_spectrum.rs` measures each capture stage on a synthetic voice, band by band, relative to 1 kHz (`cargo run --release -p rust-livekit --example voice_spectrum`). Run on the dev PC, 2026-12-11 (synthetic voice, so read sizes and directions, not exact numbers):

| Stage                                   | 8 kHz        | 12 kHz       | 18 kHz       |
| --------------------------------------- | ------------ | ------------ | ------------ |
| WebRTC high-pass or echo canceller      | -0.2         | -1.4         | -17.7        |
| Echo canceller while others talk        | -1.6 to -2.9 | -4.6 to -5.4 | -21          |
| Gain control alone                      | flat         | flat         | flat         |
| RNNoise Standard                        | -1.3 to -4.5 | -1.7 to -4.9 | -2.2 to -6.3 |
| Natural (before 0.8.4)                  | -1.6 to -1.8 | -2.1 to -2.3 | -2.4 to -2.5 |
| **The default chain, all of the above** | -8 to -10    | -10 to -19   | -27 to -35   |
| The same without the echo canceller     | -3.4 to -5.3 | -4.5 to -6.2 | -5.5 to -7.6 |

**Findings.** (1) WebRTC's processing runs at **32 kHz inside** whenever its echo canceller, high-pass or noise suppression is on (`maximum_internal_processing_rate` defaults to 32000 in the shipped libwebrtc, and the SDK does not expose it), so the band above about 12 kHz is gone. While others talk, the canceller's suppressor also turns 6 to 12 kHz down. (2) Each later stage takes a little more off the top, and the losses add. (3) The **Light** noise filter blended dry and filtered sound 10 ms apart, a comb filter (fixed, below).

**Changes (decided by Andy, 2026-12-11).**

- **I use headphones** (Settings → Audio, `AudioPrefs.headphones`, default off): no echo canceller, so WebRTC sees only gain control and stays at the full band. Our own high-pass (`Processing`, second-order Butterworth at 80 Hz) replaces WebRTC's, which would bring the 32 kHz processing back. Fixed for a call, like automatic volume; the voice test uses it too. Default off because on speakers the table would hear itself echo (the DM's microphone has sat beside speakers). The platform engine passes it to WebRTC's own options.
- **Natural and Broadcast give some air back**: Natural's high shelf goes from -1 dB at 9 kHz to +1.5 dB at 7 kHz, Broadcast's from +1 dB at 10 kHz to +2.5 dB at 9 kHz, with its 3.5 kHz presence lowered from +2.5 to +2 dB, so Warm < Natural < Broadcast at the top stays true and every preset is still deeper than it is bright (tests).
- **Light's comb fixed**: RNNoise's output is one block (480 samples) late; Light now blends it with the previous dry block. Test: `light_blends_the_dry_sound_in_step_with_the_filtered_one` (failed before the fix).

**Not done.** WebRTC's noise suppression (used only when our filter is Off) still brings the 32 kHz processing back. **Not heard.** None of this has had a listening test on real headsets.

**Left for later.** The hum notches (`engine/denoise.rs`) cut narrow notches up to 360 Hz, inside a deep voice's range. Small, and they match the "high-pitched" first listen, but change them only after an A/B listen.

**Not measured.** The unit tests prove the filters' gains, the compressor's evening-out, the limiter and silence. Whether Natural _sounds_ better on Andy's headset is a listening test.

## Room and the tail between words (0.8.4 listening)

**Why.** Andy heard a "slight echo/hall quality" in the 0.8.4 voice test, where there is no network and no
echo path — the microphone is closed while the clip plays — so whatever he heard came from the capture chain's own
treatment of the room. `examples/room_tail.rs` answers the direct question: does any stage lift the decay after a
syllable relative to the voice itself? It feeds a synthetic burst plus an exponential room decay (T60 0.4 s, 18 dB down)
through each stage and reports the tail-to-voice ratio against the input's own.

**Measured (dev PC, 2026-12-13), change in tail vs voice in dB, positive = more room.** The second column is a livelier
room (12 dB down, T60 0.6 s). `cargo run --release -p rust-livekit --example room_tail -- -18 400`.

| Stage                                   | Quiet room         | Lively room        |
| --------------------------------------- | ------------------ | ------------------ |
| WebRTC auto gain only (headphones)      | +1.2               | +0.2               |
| WebRTC auto gain + echo canceller       | +3.8               | +0.9               |
| RNNoise Light / Standard / Strong       | -1.2 / -0.5 / -0.5 | -2.7 / -3.7 / -3.7 |
| Tone Natural / Warm / Broadcast         | +0.8 / +0.6 / +1.5 | +1.1 / +1.0 / +1.8 |
| Headphones chain (Light / Std / Strong) | +1.5 / +0.9 / +0.9 | -0.4 / -1.6 / -1.7 |
| Speakers chain, Standard                | +4.0               | -0.3               |

**Levels, beside the tail** (the example prints them, so "louder" is never mistaken for "richer"): on the same take
Natural is 2.0 dB below the input, Warm 2.4 dB and Broadcast 3.2 dB, so Broadcast, the preset Andy picked by ear, is the
**quietest** of the three rather than the loudest.

**Finding.** Every stage is within about 2 dB of neutral, and a livelier room makes the chain take the tail away
rather than add it. The chain cannot turn a dry recording into a hall, so the ambience is not reverberation the
processing introduced. The one thing 0.8.4 did that is measured in tens of dB is the **band above 12 kHz**: with echo
cancelling on it was down 18 dB at 18 kHz and 20 to 35 dB in the default chain; in headphones mode it arrives. What
sits up there in a close-mic recording is room air, breath and hiss, which is heard as space. The presets' upper shelf
adds a little on top of it (Natural +1.1 dB of tail, Broadcast +1.8).

**Next, before changing the chain:** the same voice test with **I use headphones** on, then off. If the hall goes with
echo cancelling back on, it is that top band, and the answer is tone-shaping (a gentle high cut above 14 kHz, or a
narrower shelf) rather than a gate; if it stays, the room is real and a downward expander keyed on level is the tool.

**Conclusion (Andy, 2026-12-13).** Headset only, no speakers. With **Voice tone Off and headphones off**, the four
presets sound consistent. With **headphones on**, a very slight "reverb" is audible and hard to place; "pretty good now".
That is the band above 12 kHz, not time: the canceller used to take away the room's high-frequency ambience with
everything else above 12 kHz, and that ambience is what reads as space (the tone presets are constant across the
comparison, so they are not the cause; and the voice test applies one preset, never two). Nothing to fix — it is the
trade the switch exists to make, it is slight, and it is now said in the app and the Player guide. A high cut above
14 kHz in headphones mode is the lever if a real session ever makes it bothersome.

## The voice test

`engine/voice_test.rs`, driven from Settings → Audio (`VoiceTestRows.tsx`). It records 5 or 10 seconds through the same capture chain a call uses (gain, WebRTC cleaning, RNNoise, with the player's saved settings) and keeps the result **just before the tone stage**, so the clip can be replayed under any preset (`render`) and the presets compared on identical audio. It runs its own short-lived input and output streams, independent of any call, and the clip is held in memory only. **Not covered:** the Opus 128 kbps encode and the network, so it shows what is sent, not exactly what a friend hears; and echo cancellation (the microphone is closed while the clip plays). The rows are hidden until the player presses the flask icon before **Voice tone** (since 0.8.0), and hiding them, or closing Settings, stops a recording or playback that is running. The panel polls the status about six times a second only while a recording or playback is running, and not while the window is hidden. Unit-tested without a sound card (`render`, the phase logic); `cargo test -p rust-livekit -- --ignored voice_test_records` runs the real devices (passed on the dev PC, which proves the streams open, not that it sounds right).

## Device list on Linux

cpal's ALSA host lists every PCM, many sharing one description. `engine/device_list.rs` keeps `default`, `pipewire`, `pulse` and each card's `sysdefault:` entry, and uses the PCM id (not the name) as the id. A choice saved by name before 0.6.6 still matches by name.
