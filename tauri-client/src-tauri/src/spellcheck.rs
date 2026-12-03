//! Spell checking in the panels' text boxes (0.6.7). WebView2 (Windows) and WKWebView (macOS) check spelling in
//! editable fields on their own, in the system's languages, once the page marks the field `spellcheck`. WebKitGTK
//! (Linux) does not: its spell checker is off until the app turns it on, and it then uses `enchant` and whatever
//! dictionaries are installed (`hunspell-en-au` and so on). Nothing is bundled and nothing is sent anywhere; the
//! words you add through the right-click menu are kept by the platform. docs/guides/INSTALLING-THE-APP.md says
//! which package to install on each Linux family.

use tauri::WebviewWindow;

/// Switches the webview's spell checker on, following the system language. A no-op off Linux.
pub fn enable(window: &WebviewWindow) {
    #[cfg(target_os = "linux")]
    linux::enable(window);
    #[cfg(not(target_os = "linux"))]
    let _ = window;
}

/// The spell-checking languages for the system locale (`en_AU.UTF-8` gives `en_AU`, then `en`), best first.
/// `C` and `POSIX` (no real locale) give none, so WebKit keeps its own default.
#[cfg(any(target_os = "linux", test))]
pub fn languages_for(locale: &str) -> Vec<String> {
    let base = locale.split(['.', '@']).next().unwrap_or_default().trim();
    if base.is_empty() || base == "C" || base == "POSIX" {
        return Vec::new();
    }
    let mut out = vec![base.to_string()];
    if let Some((language, _region)) = base.split_once('_') {
        if !language.is_empty() {
            out.push(language.to_string());
        }
    }
    out
}

/// The locale the desktop session runs in, by the usual precedence (`LC_ALL`, then `LC_MESSAGES`, then `LANG`).
#[cfg(target_os = "linux")]
pub fn system_locale() -> String {
    ["LC_ALL", "LC_MESSAGES", "LANG"]
        .into_iter()
        .filter_map(|name| std::env::var(name).ok())
        .find(|value| !value.is_empty())
        .unwrap_or_default()
}

#[cfg(target_os = "linux")]
mod linux {
    use tauri::WebviewWindow;
    use webkit2gtk::{WebContextExt, WebViewExt};

    pub fn enable(window: &WebviewWindow) {
        let languages = super::languages_for(&super::system_locale());
        let _ = window.with_webview(move |webview| {
            if let Some(context) = webview.inner().context() {
                context.set_spell_checking_enabled(true);
                if !languages.is_empty() {
                    let refs: Vec<&str> = languages.iter().map(String::as_str).collect();
                    context.set_spell_checking_languages(&refs);
                }
            }
        });
    }
}

#[cfg(test)]
#[path = "../test/spellcheck.rs"]
mod tests;
