//! The two sound-card callbacks, written as plain functions so they can be driven without a sound card.
//!
//! `on_input` takes whatever the microphone delivers (any rate, any channel count), turns it into 10 ms
//! blocks, runs them through the capture pipeline and hands the result to the sink (LiveKit). `on_output`
//! fills the speakers' buffer from the playout mixer and tells the echo canceller exactly what it played.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

use crate::voice_fx::capture::Blocker;
use crate::voice_fx::{BLOCK, SAMPLE_RATE};

use super::capture::{CapturePipeline, Level};
use super::playout::Playout;
use super::processing::{Processing, ProcessingOptions};
use super::rate::Rate;

type Sink = Box<dyn FnMut(&[f32]) + Send>;

struct InputSide {
    rate: Option<(u32, Rate)>,
    blocker: Blocker,
}

struct OutputSide {
    rate: Option<(u32, Rate)>,
    /// Mono samples at the device rate, made but not yet delivered.
    ready: VecDeque<f32>,
}

/// How often (in 10 ms blocks) the canceller is told the current delay.
const DELAY_UPDATE_BLOCKS: u32 = 100;

pub struct Duplex {
    pub playout: Arc<Mutex<Playout>>,
    pub processing: Arc<Mutex<Processing>>,
    pub capture: Arc<Mutex<CapturePipeline>>,
    pub level: Level,
    sink: Mutex<Sink>,
    input: Mutex<InputSide>,
    output: Mutex<OutputSide>,
    /// Device buffer latencies, set by whoever opens the streams.
    input_latency_ms: AtomicU32,
    output_latency_ms: AtomicU32,
    blocks: AtomicU32,
}

impl Duplex {
    pub fn new(options: ProcessingOptions, sink: Sink) -> Arc<Self> {
        let processing = Arc::new(Mutex::new(Processing::new(options)));
        let level = Level::default();
        Arc::new(Self {
            playout: Arc::new(Mutex::new(Playout::new())),
            capture: Arc::new(Mutex::new(CapturePipeline::new(
                processing.clone(),
                level.clone(),
            ))),
            processing,
            level,
            sink: Mutex::new(sink),
            input: Mutex::new(InputSide {
                rate: None,
                blocker: Blocker::default(),
            }),
            output: Mutex::new(OutputSide {
                rate: None,
                ready: VecDeque::new(),
            }),
            input_latency_ms: AtomicU32::new(20),
            output_latency_ms: AtomicU32::new(30),
            blocks: AtomicU32::new(0),
        })
    }

    pub fn set_device_latency_ms(&self, input: u32, output: u32) {
        self.set_input_latency_ms(input);
        self.set_output_latency_ms(output);
    }

    pub fn set_input_latency_ms(&self, ms: u32) {
        self.input_latency_ms.store(ms, Ordering::Relaxed);
    }

    pub fn set_output_latency_ms(&self, ms: u32) {
        self.output_latency_ms.store(ms, Ordering::Relaxed);
    }

    /// Microphone samples, interleaved, at the device's rate.
    pub fn on_input(&self, data: &[f32], channels: usize, rate: u32) {
        let channels = channels.max(1);
        let mono: Vec<f32> = data
            .chunks_exact(channels)
            .map(|f| f.iter().sum::<f32>() / channels as f32)
            .collect();
        let mut input = self.input.lock().unwrap_or_else(|e| e.into_inner());
        if input.rate.as_ref().map(|(r, _)| *r) != Some(rate) {
            input.rate = Some((rate, Rate::new(rate, SAMPLE_RATE)));
        }
        let mut converted = Vec::with_capacity(mono.len() + 16);
        input
            .rate
            .as_mut()
            .unwrap()
            .1
            .process(&mono, &mut converted);
        input.blocker.push(&converted);
        while let Some(block) = input.blocker.next_block() {
            let cleaned = self
                .capture
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .process(&block);
            (self.sink.lock().unwrap_or_else(|e| e.into_inner()))(&cleaned);
        }
    }

    /// Fills the speakers' buffer (interleaved, at the device's rate).
    pub fn on_output(&self, data: &mut [f32], channels: usize, rate: u32) {
        let channels = channels.max(1);
        let frames = data.len() / channels;
        let mut output = self.output.lock().unwrap_or_else(|e| e.into_inner());
        if output.rate.as_ref().map(|(r, _)| *r) != Some(rate) {
            output.rate = Some((rate, Rate::new(SAMPLE_RATE, rate)));
        }
        while output.ready.len() < frames {
            let block = self
                .playout
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .next_block();
            debug_assert_eq!(block.len(), BLOCK);
            self.processing
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .played(&block);
            let mut converted = Vec::with_capacity(BLOCK + 16);
            output
                .rate
                .as_mut()
                .unwrap()
                .1
                .process(&block, &mut converted);
            output.ready.extend(converted);

            let n = self.blocks.fetch_add(1, Ordering::Relaxed) + 1;
            if n.is_multiple_of(DELAY_UPDATE_BLOCKS) {
                let queued_ms = (output.ready.len() as u64 * 1000 / u64::from(rate)) as u32;
                let delay = self.input_latency_ms.load(Ordering::Relaxed)
                    + self.output_latency_ms.load(Ordering::Relaxed)
                    + queued_ms;
                self.processing
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .set_delay_ms(delay as i32);
            }
        }
        for frame in data.chunks_exact_mut(channels) {
            let s = output.ready.pop_front().unwrap_or(0.0);
            frame.fill(s);
        }
    }
}

#[cfg(test)]
#[path = "../../test/engine/duplex.rs"]
mod tests;
