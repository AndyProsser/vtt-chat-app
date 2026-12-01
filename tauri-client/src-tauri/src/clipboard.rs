//! Reading a picture from the system clipboard for "paste a picture as a handout".
//!
//! The webview's own paste event is unreliable for images on some platforms (WebKitGTK especially),
//! so Rust reads the clipboard itself and hands the panel a PNG.

use base64::Engine;

/// RGBA pixels as a base64 PNG.
pub fn rgba_to_png_base64(width: u32, height: u32, rgba: &[u8]) -> Result<String, String> {
    if rgba.len() != (width as usize) * (height as usize) * 4 {
        return Err("the clipboard picture has an unexpected size".into());
    }
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
        writer.write_image_data(rgba).map_err(|e| e.to_string())?;
    }
    Ok(base64::engine::general_purpose::STANDARD.encode(out))
}

/// The picture on the clipboard as a base64 PNG, or `None` if there is none (or only text).
#[tauri::command]
pub async fn clipboard_picture() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut clipboard = arboard::Clipboard::new().map_err(|e| e.to_string())?;
        match clipboard.get_image() {
            Ok(image) => {
                rgba_to_png_base64(image.width as u32, image.height as u32, &image.bytes).map(Some)
            }
            // Text, nothing, or a format we cannot read: simply no picture.
            Err(_) => Ok(None),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
#[path = "../test/clipboard.rs"]
mod tests;
