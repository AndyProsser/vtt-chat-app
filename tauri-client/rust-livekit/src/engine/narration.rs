//! A narration for Lore Import: the DM talks about their world, and the recording is uploaded to be transcribed.
//!
//! It is captured through the same chain as a call (their microphone, volume and noise filtering), on its own
//! short-lived input stream, and held in memory as 16 kHz mono 16-bit, which is what Whisper wants and about 2 MB a
//! minute. Nothing is written to disk. The microphone is released the moment recording stops.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use super::denoise::NoiseFilter;
use super::duplex::Duplex;
use super::io;
use super::processing::ProcessingOptions;
use super::voice_test::TestSettings;

const OUT_RATE: u32 = 16_000;
/// Input frames that make one output sample: the capture chain runs at 48 kHz.
const DECIMATE: usize = 3;
const HEADER_BYTES: usize = 44;
/// The panel asks how the recording is going four times a second. If nobody has asked for this long, the panel is
/// gone (a closed window runs no cleanup), and the microphone is let go of.
const ABANDONED_AFTER: Duration = Duration::from_secs(15);

/// Audio as it will be uploaded, built up as the capture delivers it.
pub struct Clip {
    pcm: Vec<i16>,
    /// Interleaved samples that do not yet make a whole output sample.
    pending: Vec<f32>,
    max_samples: usize,
}

impl Clip {
    /// `max_bytes` is the largest file the server will take.
    pub fn new(max_bytes: usize) -> Self {
        Self {
            pcm: Vec::new(),
            pending: Vec::new(),
            max_samples: max_bytes.saturating_sub(HEADER_BYTES) / 2,
        }
    }

    /// Adds 48 kHz audio with `channels` interleaved. False once the clip is as large as it may be.
    pub fn push(&mut self, samples: &[f32], channels: usize) -> bool {
        self.pending.extend_from_slice(samples);
        let group = DECIMATE * channels.max(1);
        let whole = self.pending.len() / group * group;
        for chunk in self.pending[..whole].chunks_exact(group) {
            if self.pcm.len() >= self.max_samples {
                break;
            }
            let mean = chunk.iter().sum::<f32>() / group as f32;
            self.pcm
                .push((mean.clamp(-1.0, 1.0) * f32::from(i16::MAX)) as i16);
        }
        self.pending.drain(..whole);
        self.pcm.len() < self.max_samples
    }

    pub fn is_empty(&self) -> bool {
        self.pcm.is_empty()
    }

    fn millis(&self) -> u32 {
        (self.pcm.len() as u64 * 1000 / u64::from(OUT_RATE)) as u32
    }

    pub fn wav(&self) -> Vec<u8> {
        let data = (self.pcm.len() * 2) as u32;
        let mut out = Vec::with_capacity(HEADER_BYTES + data as usize);
        out.extend_from_slice(b"RIFF");
        out.extend_from_slice(&(36 + data).to_le_bytes());
        out.extend_from_slice(b"WAVEfmt ");
        out.extend_from_slice(&16u32.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes()); // PCM
        out.extend_from_slice(&1u16.to_le_bytes()); // mono
        out.extend_from_slice(&OUT_RATE.to_le_bytes());
        out.extend_from_slice(&(OUT_RATE * 2).to_le_bytes());
        out.extend_from_slice(&2u16.to_le_bytes());
        out.extend_from_slice(&16u16.to_le_bytes());
        out.extend_from_slice(b"data");
        out.extend_from_slice(&data.to_le_bytes());
        for sample in &self.pcm {
            out.extend_from_slice(&sample.to_le_bytes());
        }
        out
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Phase {
    #[default]
    Idle,
    Recording,
    /// A recording is held, waiting to be added or discarded.
    Ready,
}

impl Phase {
    pub fn name(self) -> &'static str {
        match self {
            Self::Idle => "idle",
            Self::Recording => "recording",
            Self::Ready => "ready",
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Status {
    pub phase: Phase,
    pub elapsed_ms: u32,
    /// How loud the voice is right now while recording, 0 to 1.
    pub level: f32,
    pub error: Option<String>,
}

#[derive(Default)]
struct Inner {
    phase: Phase,
    clip: Option<Clip>,
    started: Option<Instant>,
    level: super::capture::Level,
    error: Option<String>,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
    /// When the panel last asked how it is going.
    seen: Option<Instant>,
}

#[derive(Clone, Default)]
pub struct Narrator {
    inner: Arc<Mutex<Inner>>,
}

impl Narrator {
    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn seen_at(&self, at: Instant) {
        self.lock().seen = Some(at);
    }

    fn abandoned(&self, now: Instant) -> bool {
        self.lock()
            .seen
            .is_some_and(|seen| now.saturating_duration_since(seen) > ABANDONED_AFTER)
    }

    pub fn status(&self) -> Status {
        self.seen_at(Instant::now());
        let inner = self.lock();
        let recording = inner.phase == Phase::Recording;
        Status {
            phase: inner.phase,
            elapsed_ms: match (&inner.clip, inner.started) {
                (_, Some(at)) if recording => at.elapsed().as_millis() as u32,
                (Some(clip), _) => clip.millis(),
                _ => 0,
            },
            level: if recording { inner.level.get() } else { 0.0 },
            error: inner.error.clone(),
        }
    }

    /// Starts recording, up to `max_bytes` of WAV. Returns at once; [`status`](Self::status) says how it is going.
    pub fn start(&self, settings: TestSettings, max_bytes: usize) -> Result<(), String> {
        let mut inner = self.lock();
        match inner.phase {
            Phase::Idle => {}
            Phase::Recording => return Err("a narration is already recording".into()),
            Phase::Ready => return Err("add or discard the last narration first".into()),
        }
        let stop = Arc::new(AtomicBool::new(false));
        inner.stop = stop.clone();
        inner.phase = Phase::Recording;
        inner.error = None;
        inner.clip = None;
        inner.started = Some(Instant::now());
        inner.seen = inner.started;
        let this = self.clone();
        match std::thread::Builder::new()
            .name("narration".into())
            .spawn(move || this.run(settings, max_bytes, stop))
        {
            Ok(thread) => {
                inner.thread = Some(thread);
                Ok(())
            }
            Err(e) => {
                inner.phase = Phase::Idle;
                Err(e.to_string())
            }
        }
    }

    fn run(&self, settings: TestSettings, max_bytes: usize, stop: Arc<AtomicBool>) {
        let tap = Arc::new(Mutex::new(Vec::<f32>::new()));
        let duplex = Duplex::new(
            ProcessingOptions {
                // Nothing is being played to cancel.
                echo_cancellation: false,
                gain_control: settings.auto_gain,
                noise_suppression: settings.noise_filter == NoiseFilter::Off,
                ..Default::default()
            },
            Box::new(|_| {}),
        );
        {
            let mut capture = duplex.capture.lock().unwrap_or_else(|e| e.into_inner());
            capture.set_noise_filter(settings.noise_filter);
            capture.set_gain(settings.mic_gain);
            capture.set_tap(Some(tap.clone()));
        }
        self.lock().level = duplex.level.clone();

        let input = match io::start_input(settings.input.as_deref(), duplex.clone()) {
            Ok(running) => running,
            Err(message) => {
                let mut inner = self.lock();
                inner.phase = Phase::Idle;
                inner.error = Some(format!("could not open the microphone: {message}"));
                return;
            }
        };
        let mut clip = Clip::new(max_bytes);
        let mut room = true;
        while room && !stop.load(Ordering::Relaxed) && !self.abandoned(Instant::now()) {
            std::thread::sleep(Duration::from_millis(50));
            let heard = std::mem::take(&mut *tap.lock().unwrap_or_else(|e| e.into_inner()));
            room = clip.push(&heard, 1);
        }
        input.stop();
        let heard = std::mem::take(&mut *tap.lock().unwrap_or_else(|e| e.into_inner()));
        clip.push(&heard, 1);

        let mut inner = self.lock();
        inner.phase = if clip.is_empty() {
            inner.error = Some("nothing was heard from the microphone".into());
            Phase::Idle
        } else {
            Phase::Ready
        };
        inner.clip = (!clip.is_empty()).then_some(clip);
    }

    /// Stops recording and waits until the microphone has been released. What was heard is kept.
    pub fn stop(&self) {
        let thread = {
            let mut inner = self.lock();
            inner.stop.store(true, Ordering::Relaxed);
            inner.thread.take()
        };
        if let Some(thread) = thread {
            let _ = thread.join();
        }
    }

    /// The held recording as a WAV file, if there is one. It stays held until [`discard`](Self::discard).
    pub fn wav(&self) -> Option<Vec<u8>> {
        let inner = self.lock();
        (inner.phase == Phase::Ready)
            .then(|| inner.clip.as_ref().map(Clip::wav))
            .flatten()
    }

    /// Stops if need be and forgets the recording.
    pub fn discard(&self) {
        self.stop();
        let mut inner = self.lock();
        inner.phase = Phase::Idle;
        inner.clip = None;
        inner.error = None;
    }

    #[cfg(test)]
    fn hold_for_test(&self, samples: Vec<f32>) {
        let mut clip = Clip::new(usize::MAX);
        clip.push(&samples, 1);
        let mut inner = self.lock();
        inner.phase = Phase::Ready;
        inner.clip = Some(clip);
    }
}

#[cfg(test)]
#[path = "../../test/engine/narration.rs"]
mod tests;
