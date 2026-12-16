//! Campaign → Notes → Lore Import → Record: a narration, captured by `rust_livekit::engine::narration` and uploaded as
//! a source. This turns the player's saved audio settings into its inputs and does the upload.

use rust_livekit::engine::narration::{Narrator, Phase};
use rust_livekit::engine::voice_test::TestSettings;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State};

use crate::account_commands::AccountState;
use crate::audio_prefs::AudioPrefs;

/// A narration has the microphone to itself: not while it is live in voice. Mute releases the device, so muted is fine.
fn may_record(in_voice: bool, muted: bool) -> Result<(), String> {
    if in_voice && !muted {
        return Err("Leave voice or mute before recording a narration".into());
    }
    Ok(())
}

fn may_record_now(app: &AppHandle) -> Result<(), String> {
    let in_voice = app
        .state::<rust_livekit::SharedClient>()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .is_some();
    may_record(
        in_voice,
        app.state::<crate::mic_gate::MicGate>().user_muted(),
    )
}

#[tauri::command]
pub async fn narration_start(
    app: AppHandle,
    narrator: State<'_, Narrator>,
    max_bytes: usize,
) -> Result<(), String> {
    may_record_now(&app)?;
    let dir = crate::account::data_dir(&app).ok_or("no place to read the audio settings")?;
    let prefs = AudioPrefs::load(&dir);
    narrator.start(
        TestSettings {
            input: prefs.input.clone(),
            output: None,
            mic_gain: prefs.mic_gain.unwrap_or(1.0),
            auto_gain: prefs.auto_gain_on(),
            headphones: prefs.headphones_on(),
            noise_filter: prefs.noise_filter_level(),
        },
        max_bytes.min(crate::account::MAX_GM_UPLOAD_BYTES),
    )
}

/// Stops recording, keeping what was heard. Returns once the microphone is released.
#[tauri::command]
pub async fn narration_stop(narrator: State<'_, Narrator>) -> Result<(), String> {
    let narrator = narrator.inner().clone();
    tokio::task::spawn_blocking(move || narrator.stop())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn narration_status(
    app: AppHandle,
    narrator: State<'_, Narrator>,
) -> Result<Value, String> {
    // Asked four times a second while recording, which is also when to notice they have gone live in voice.
    if narrator.status().phase == Phase::Recording && may_record_now(&app).is_err() {
        let narrator = narrator.inner().clone();
        let _ = tokio::task::spawn_blocking(move || narrator.stop()).await;
    }
    let status = narrator.status();
    Ok(json!({
        "phase": status.phase.name(),
        "elapsedMs": status.elapsed_ms,
        "level": status.level,
        "error": status.error,
    }))
}

/// Uploads the held recording to `campaign_id` as a Lore Import source. It is forgotten only once the server has it.
#[tauri::command]
pub async fn narration_finish(
    account: State<'_, AccountState>,
    narrator: State<'_, Narrator>,
    campaign_id: String,
) -> Result<(), String> {
    let bytes = narrator.wav().ok_or("there is no narration to add")?;
    crate::account_commands::lore_upload_bytes(&account, &campaign_id, "Narration.wav", bytes)
        .await?;
    narrator.discard();
    Ok(())
}

#[tauri::command]
pub async fn narration_discard(narrator: State<'_, Narrator>) -> Result<(), String> {
    let narrator = narrator.inner().clone();
    tokio::task::spawn_blocking(move || narrator.discard())
        .await
        .map_err(|e| e.to_string())
}

#[cfg(test)]
#[path = "../test/narration_commands.rs"]
mod tests;
