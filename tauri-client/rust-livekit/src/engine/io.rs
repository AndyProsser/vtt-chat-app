//! The sound card, through cpal. Each stream lives on its own thread (cpal streams must stay on the
//! thread that made them) and is closed by stopping that thread, so stopping the input really releases
//! the microphone and the OS "microphone in use" light goes out.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};

use super::device_list::{curate, RawDevice};
use super::duplex::Duplex;
use crate::devices::{DeviceEntry, DeviceList};

/// A running stream; dropping or [`stop`](Running::stop)ping it closes the device.
pub struct Running {
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl Running {
    pub fn stop(mut self) {
        self.shutdown();
    }

    fn shutdown(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        self.shutdown();
    }
}

/// The input and output devices the system offers. cpal identifies devices by name, so the name is the
/// id (which is also how the app remembers a choice on Linux, where the platform ids are empty).
///
/// The list is cached for a few seconds: enumerating devices over and over leaks memory in some cpal
/// backends on Windows (RustAudio/cpal#802), and the Settings screen asks every time it opens.
pub fn list_devices() -> DeviceList {
    static CACHE: Mutex<Option<(Instant, DeviceList)>> = Mutex::new(None);
    let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((at, list)) = cache.as_ref() {
        if at.elapsed() < DEVICE_LIST_TTL {
            return list.clone();
        }
    }
    let list = scan_devices();
    *cache = Some((Instant::now(), list.clone()));
    list
}

const DEVICE_LIST_TTL: Duration = Duration::from_secs(5);

fn scan_devices() -> DeviceList {
    let host = cpal::default_host();
    let alsa = cfg!(target_os = "linux");
    let entries = |devices: Option<Vec<cpal::Device>>| -> Vec<DeviceEntry> {
        let raw = devices
            .unwrap_or_default()
            .iter()
            .filter_map(|d| d.description().ok())
            .map(|x| RawDevice {
                // On ALSA the driver is the PCM id, which is unique; the name is not.
                key: match x.driver() {
                    Some(pcm) if alsa && !pcm.is_empty() => pcm.to_string(),
                    _ => x.name().to_string(),
                },
                name: x.name().to_string(),
            })
            .collect();
        curate(raw, alsa)
    };
    DeviceList {
        inputs: entries(host.input_devices().ok().map(Iterator::collect)),
        outputs: entries(host.output_devices().ok().map(Iterator::collect)),
    }
}

/// The device a saved choice names: by its id (the PCM id on ALSA), or by name for a choice saved before
/// 0.6.6, when the name was the id.
fn find(devices: impl Iterator<Item = cpal::Device>, wanted: &str) -> Option<cpal::Device> {
    let devices: Vec<cpal::Device> = devices.collect();
    let by_id = devices.iter().position(|d| {
        d.description()
            .is_ok_and(|x| x.driver() == Some(wanted) || x.name() == wanted && x.driver().is_none())
    });
    let index = by_id.or_else(|| {
        devices
            .iter()
            .position(|d| d.description().is_ok_and(|x| x.name() == wanted))
    })?;
    devices.into_iter().nth(index)
}

/// Starts the microphone (`device` by name, or the system default) feeding `duplex.on_input`.
pub fn start_input(device: Option<&str>, duplex: Arc<Duplex>) -> Result<Running, String> {
    spawn(
        "engine-input",
        device.map(str::to_string),
        duplex,
        build_input,
    )
}

/// Starts the speakers (`device` by name, or the system default) pulling from `duplex.on_output`.
pub fn start_output(device: Option<&str>, duplex: Arc<Duplex>) -> Result<Running, String> {
    spawn(
        "engine-output",
        device.map(str::to_string),
        duplex,
        build_output,
    )
}

type Builder = fn(Option<String>, Arc<Duplex>) -> Result<cpal::Stream, String>;

fn spawn(
    name: &str,
    device: Option<String>,
    duplex: Arc<Duplex>,
    build: Builder,
) -> Result<Running, String> {
    let stop = Arc::new(AtomicBool::new(false));
    let (ready_tx, ready_rx) = mpsc::channel::<Result<(), String>>();
    let thread_stop = stop.clone();
    let thread = std::thread::Builder::new()
        .name(name.into())
        .spawn(move || {
            let stream = match build(device, duplex) {
                Ok(stream) => stream,
                Err(message) => {
                    let _ = ready_tx.send(Err(message));
                    return;
                }
            };
            let _ = ready_tx.send(Ok(()));
            while !thread_stop.load(Ordering::Relaxed) {
                std::thread::sleep(Duration::from_millis(20));
            }
            drop(stream);
        })
        .map_err(|e| e.to_string())?;
    match ready_rx.recv_timeout(Duration::from_secs(5)) {
        Ok(Ok(())) => Ok(Running {
            stop,
            thread: Some(thread),
        }),
        Ok(Err(message)) => {
            let _ = thread.join();
            Err(message)
        }
        Err(_) => {
            stop.store(true, Ordering::Relaxed);
            Err("the audio device did not start in time".into())
        }
    }
}

fn build_input(device: Option<String>, duplex: Arc<Duplex>) -> Result<cpal::Stream, String> {
    let host = cpal::default_host();
    let device = match device.as_deref() {
        Some(name) => find(host.input_devices().map_err(|e| e.to_string())?, name)
            .ok_or_else(|| format!("no microphone called “{name}”"))?,
        None => host.default_input_device().ok_or("no microphone found")?,
    };
    let config = device.default_input_config().map_err(|e| e.to_string())?;
    let (channels, rate) = (config.channels() as usize, config.sample_rate());
    let on_error = |err| eprintln!("[engine] input stream error: {err}");
    let stream = match config.sample_format() {
        cpal::SampleFormat::F32 => {
            let mut told = false;
            device.build_input_stream(
                config.into(),
                move |data: &[f32], _| {
                    if !told {
                        told = true;
                        duplex.set_input_latency_ms(buffer_ms(data.len(), channels, rate));
                    }
                    duplex.on_input(data, channels, rate)
                },
                on_error,
                None,
            )
        }
        cpal::SampleFormat::I16 => device.build_input_stream(
            config.into(),
            move |data: &[i16], _| {
                let f: Vec<f32> = data.iter().map(|s| *s as f32 / i16::MAX as f32).collect();
                duplex.on_input(&f, channels, rate)
            },
            on_error,
            None,
        ),
        cpal::SampleFormat::U16 => device.build_input_stream(
            config.into(),
            move |data: &[u16], _| {
                let f: Vec<f32> = data
                    .iter()
                    .map(|s| (*s as f32 - 32768.0) / 32768.0)
                    .collect();
                duplex.on_input(&f, channels, rate)
            },
            on_error,
            None,
        ),
        other => return Err(format!("unsupported microphone format {other:?}")),
    }
    .map_err(|e| e.to_string())?;
    stream.play().map_err(|e| e.to_string())?;
    Ok(stream)
}

fn build_output(device: Option<String>, duplex: Arc<Duplex>) -> Result<cpal::Stream, String> {
    let host = cpal::default_host();
    let device = match device.as_deref() {
        Some(name) => find(host.output_devices().map_err(|e| e.to_string())?, name)
            .ok_or_else(|| format!("no speakers called “{name}”"))?,
        None => host.default_output_device().ok_or("no speakers found")?,
    };
    let config = device.default_output_config().map_err(|e| e.to_string())?;
    let (channels, rate) = (config.channels() as usize, config.sample_rate());
    let on_error = |err| eprintln!("[engine] output stream error: {err}");
    let stream = match config.sample_format() {
        cpal::SampleFormat::F32 => {
            let mut told = false;
            device.build_output_stream(
                config.into(),
                move |data: &mut [f32], _| {
                    if !told {
                        told = true;
                        duplex.set_output_latency_ms(buffer_ms(data.len(), channels, rate));
                    }
                    duplex.on_output(data, channels, rate)
                },
                on_error,
                None,
            )
        }
        cpal::SampleFormat::I16 => {
            let mut scratch = Vec::new();
            device.build_output_stream(
                config.into(),
                move |data: &mut [i16], _| {
                    scratch.resize(data.len(), 0.0);
                    duplex.on_output(&mut scratch, channels, rate);
                    for (o, s) in data.iter_mut().zip(&scratch) {
                        *o = (s.clamp(-1.0, 1.0) * i16::MAX as f32) as i16;
                    }
                },
                on_error,
                None,
            )
        }
        cpal::SampleFormat::U16 => {
            let mut scratch = Vec::new();
            device.build_output_stream(
                config.into(),
                move |data: &mut [u16], _| {
                    scratch.resize(data.len(), 0.0);
                    duplex.on_output(&mut scratch, channels, rate);
                    for (o, s) in data.iter_mut().zip(&scratch) {
                        *o = ((s.clamp(-1.0, 1.0) * 32767.0) + 32768.0) as u16;
                    }
                },
                on_error,
                None,
            )
        }
        other => return Err(format!("unsupported speaker format {other:?}")),
    }
    .map_err(|e| e.to_string())?;
    stream.play().map_err(|e| e.to_string())?;
    Ok(stream)
}

/// A device callback's buffer, in milliseconds. The path from speaker to microphone crosses about two of
/// these on each side, so this is the canceller's starting guess for the delay, not a measurement.
fn buffer_ms(samples: usize, channels: usize, rate: u32) -> u32 {
    (samples / channels.max(1)) as u32 * 2000 / rate.max(1)
}

#[cfg(test)]
#[path = "../../test/engine/io.rs"]
mod tests;
