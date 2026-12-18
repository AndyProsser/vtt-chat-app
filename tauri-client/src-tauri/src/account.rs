//! Account and server settings for the signed-in player, owned by Rust.
//!
//! Why Rust and not the panels: the webview's CSP allows no remote origin (CLAUDE.md §8.1), so a
//! panel cannot `fetch` the server. A panel asks Rust to sign in; Rust talks to the backend, keeps
//! the session token, and on the next launch signs straight back in with no window open — the
//! "install it, sign in once, hide it" promise. First-run account creation is not here: it happens
//! on the browser join page (docs/architecture/JOIN-FLOW.md).

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// What survives a restart. The token is a long-lived, remotely revocable session, never the password.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    pub server: Option<String>,
    pub session_token: Option<String>,
    pub campaign_id: Option<String>,
    /// Not secret: shown in the panel and used to tell "mine" from "theirs" in chat.
    pub user_id: Option<String>,
    pub display_name: Option<String>,
    /// The player's own portrait (`avatar:<id>` or `emblem:<name>`), shown in Profile.
    #[serde(default)]
    pub avatar_url: Option<String>,
}

const FILE_NAME: &str = "account.json";
const KEYCHAIN_SERVICE: &str = "app.vttchat.desktop";
const KEYCHAIN_USER: &str = "session-token";

/// Where the session token lives. The OS keychain in production; a map in tests.
pub trait SecretStore {
    fn get(&self) -> Option<String>;
    fn set(&self, secret: &str) -> Result<(), String>;
    fn delete(&self);
}

/// Windows Credential Manager, macOS Keychain, or the Secret Service (GNOME Keyring / KWallet) on Linux.
pub struct Keychain;

impl Keychain {
    fn entry() -> Result<keyring::Entry, keyring::Error> {
        keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_USER)
    }
}

impl SecretStore for Keychain {
    fn get(&self) -> Option<String> {
        Self::entry().ok()?.get_password().ok()
    }
    fn set(&self, secret: &str) -> Result<(), String> {
        Self::entry()
            .and_then(|e| e.set_password(secret))
            .map_err(|e| e.to_string())
    }
    fn delete(&self) {
        if let Ok(entry) = Self::entry() {
            let _ = entry.delete_credential();
        }
    }
}

impl Saved {
    pub fn load(dir: &Path) -> Self {
        Self::load_with(dir, &Keychain)
    }

    pub fn save(&self, dir: &Path) -> std::io::Result<()> {
        self.save_with(dir, &Keychain)
    }

    pub fn clear(dir: &Path) {
        Self::clear_with(dir, &Keychain)
    }

    /// The token comes from the keychain. A token still sitting in the file (written by an earlier
    /// build, or because the keychain was unavailable when it was saved) is used, and moved into the
    /// keychain the first time one is reachable.
    pub fn load_with(dir: &Path, store: &dyn SecretStore) -> Self {
        let mut saved: Self = std::fs::read_to_string(dir.join(FILE_NAME))
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        match store.get() {
            Some(token) => saved.session_token = Some(token),
            None if saved.session_token.is_some() => {
                // Migrate: rewriting stores it in the keychain and strips it from the file.
                let _ = saved.save_with(dir, store);
            }
            None => {}
        }
        saved
    }

    /// The token goes to the keychain, never the file. If there is no keychain (a headless Linux box
    /// with no Secret Service), it stays in the 0600 file instead — signing in again after every
    /// restart would be worse than a owner-only file — and the log says so.
    pub fn save_with(&self, dir: &Path, store: &dyn SecretStore) -> std::io::Result<()> {
        let mut on_disk = self.clone();
        match &self.session_token {
            Some(token) => match store.set(token) {
                Ok(()) => on_disk.session_token = None,
                Err(why) => {
                    eprintln!("keychain unavailable ({why}); keeping the token in the 0600 file")
                }
            },
            None => store.delete(),
        }
        write_private(&dir.join(FILE_NAME), &on_disk)
    }

    pub fn clear_with(dir: &Path, store: &dyn SecretStore) {
        store.delete();
        let _ = std::fs::remove_file(dir.join(FILE_NAME));
    }
}

/// Written atomically (temp + rename) with owner-only permissions where the OS has them.
fn write_private(path: &Path, saved: &Saved) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(saved)?)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600))?;
    }
    std::fs::rename(tmp, path)
}

/// The parts of the REST API a panel may reach, all under the signed-in campaign (or the DM's own
/// sound library). The server still checks who is allowed to do what; this only stops a panel — which
/// loads nothing but our own pages — from being turned into a general-purpose HTTP client.
const RELAY_CAMPAIGN_AREAS: [&str; 15] = [
    "lore",
    "handouts",
    "recordings",
    "loot",
    "sessions",
    "sounds",
    "members",
    "invites",
    "dm-swap",
    "leave",
    "characters",
    "active-character",
    "chat",
    "gm",
    "storytellers",
];

/// `handouts/abc/show` → `/api/campaigns/<id>/handouts/abc/show`; `soundboard/library` →
/// `/api/soundboard/library`. Only plain path segments (letters, digits, `-`, `_`) are accepted: no
/// `..`, no query, no scheme, no empty segment.
/// The D&D Beyond sync calls a panel may make: `(method, path, body)`. Ids are checked as plain
/// segments and the link is passed as data, never put into a path.
pub fn ddb_call(
    action: &str,
    campaign_id: &str,
    character_id: Option<&str>,
    url: Option<&str>,
) -> Result<(&'static str, &'static str, Option<Value>), AccountError> {
    let bad = || AccountError::new("bad_path", "that request is not allowed");
    let plain = |s: &str| {
        !s.is_empty()
            && s.len() <= 64
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    };
    if action == "status" {
        return Ok(("GET", "/api/ddb/status", None));
    }
    let character = character_id.filter(|c| plain(c)).ok_or_else(bad)?;
    if !plain(campaign_id) {
        return Err(bad());
    }
    let mut body = serde_json::json!({ "campaignId": campaign_id, "characterId": character });
    let path = match action {
        "link" => {
            body["url"] = Value::String(url.ok_or_else(bad)?.to_string());
            "/api/ddb/link"
        }
        "sync" => "/api/ddb/sync",
        "unlink" => "/api/ddb/unlink",
        _ => return Err(bad()),
    };
    Ok(("POST", path, Some(body)))
}

/// The calls the campaign switcher makes about a table the app is NOT in: its upcoming sessions, and the
/// person's own RSVP to one (`(method, path, body)`). Not scoped to the current campaign (that is the point), so
/// each id is checked as a plain segment and the paths are fixed: a panel cannot use this to reach anything else.
pub fn table_call(
    action: &str,
    campaign_id: &str,
    session_id: Option<&str>,
    status: Option<&str>,
) -> Result<(&'static str, String, Option<Value>), AccountError> {
    let bad = || AccountError::new("bad_path", "that request is not allowed");
    let plain = |s: &str| {
        !s.is_empty()
            && s.len() <= 64
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    };
    if !plain(campaign_id) {
        return Err(bad());
    }
    let base = format!("/api/campaigns/{campaign_id}/sessions");
    Ok(match action {
        "sessions" => ("GET", base, None),
        "rsvp" => {
            let session = session_id.filter(|x| plain(x)).ok_or_else(bad)?;
            let status = status
                .filter(|x| ["yes", "late", "no"].contains(x))
                .ok_or_else(bad)?;
            (
                "PUT",
                format!("{base}/{session}/rsvp"),
                Some(serde_json::json!({ "status": status })),
            )
        }
        _ => return Err(bad()),
    })
}

/// The join-request calls a panel may make (docs/architecture/CAMPAIGN-JOIN-REQUESTS.md):
/// `(method, path, body)`. They are not scoped to the campaign the app is in (the list of open tables is
/// for someone in none), so each id is checked as a plain segment and the message travels as data.
pub fn join_call(
    action: &str,
    campaign_id: Option<&str>,
    request_id: Option<&str>,
    message: Option<&str>,
    flag: Option<bool>,
) -> Result<(&'static str, String, Option<Value>), AccountError> {
    let bad = || AccountError::new("bad_path", "that request is not allowed");
    let plain = |s: &str| {
        !s.is_empty()
            && s.len() <= 64
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    };
    if action == "open" {
        return Ok(("GET", "/api/campaigns/open".into(), None));
    }
    let id = campaign_id.filter(|c| plain(c)).ok_or_else(bad)?;
    let base = format!("/api/campaigns/{id}");
    Ok(match action {
        "request" => {
            let body = match message.map(str::trim).filter(|m| !m.is_empty()) {
                Some(m) if m.chars().count() > 280 => {
                    return Err(AccountError::new(
                        "invalid_input",
                        "keep the message to 280 characters",
                    ))
                }
                Some(m) => serde_json::json!({ "message": m }),
                None => serde_json::json!({}),
            };
            ("POST", format!("{base}/join-requests"), Some(body))
        }
        "withdraw" => ("DELETE", format!("{base}/join-requests/mine"), None),
        "list" => ("GET", format!("{base}/join-requests"), None),
        "decide" => {
            let request = request_id.filter(|r| plain(r)).ok_or_else(bad)?;
            let approve = flag.ok_or_else(bad)?;
            (
                "POST",
                format!("{base}/join-requests/{request}/decision"),
                Some(serde_json::json!({ "approve": approve })),
            )
        }
        "allow" => (
            "PATCH",
            base,
            Some(serde_json::json!({ "allowJoin": flag.ok_or_else(bad)? })),
        ),
        _ => return Err(bad()),
    })
}

/// `/api/campaigns/<id>/recall?q=…&sessions=…` (Recall, 0.8.0): 3 to 200 characters, and `sessions` one of
/// `last3`, `last10`, `all` or a plain recording id.
pub fn recall_search_path(
    campaign_id: &str,
    query: &str,
    sessions: &str,
) -> Result<String, AccountError> {
    let bad = |m: &str| AccountError::new("invalid_input", m);
    if !plain_id(campaign_id) {
        return Err(bad("that request is not allowed"));
    }
    let query = query.trim();
    let n = query.chars().count();
    if !(3..=200).contains(&n) {
        return Err(bad("search for 3 to 200 characters"));
    }
    if !(matches!(sessions, "last3" | "last10" | "all") || plain_id(sessions)) {
        return Err(bad("that request is not allowed"));
    }
    Ok(format!(
        "/api/campaigns/{campaign_id}/recall?q={}&sessions={sessions}",
        percent_encode_component(query)
    ))
}

/// `/api/campaigns/<id>/recall/passages/<passage>`: a Recall result in its surroundings.
pub fn recall_passage_path(campaign_id: &str, passage_id: &str) -> Result<String, AccountError> {
    if !plain_id(campaign_id) || !plain_id(passage_id) {
        return Err(AccountError::new(
            "invalid_input",
            "that request is not allowed",
        ));
    }
    Ok(format!(
        "/api/campaigns/{campaign_id}/recall/passages/{passage_id}"
    ))
}

/// A character's portrait, or one line of it (character portraits, 0.9.3).
pub fn portrait_path(
    campaign_id: &str,
    character_id: &str,
    line_id: Option<&str>,
) -> Result<String, AccountError> {
    if !plain_id(campaign_id) || !plain_id(character_id) || !line_id.is_none_or(plain_id) {
        return Err(AccountError::new(
            "invalid_input",
            "that request is not allowed",
        ));
    }
    let base = format!("/api/campaigns/{campaign_id}/characters/{character_id}/portrait");
    Ok(match line_id {
        Some(line) => format!("{base}/lines/{line}"),
        None => base,
    })
}

fn plain_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// `/api/campaigns/<id>/recordings/search?q=…&limit=20`, with the search text percent-encoded. A
/// separate builder because [`relay_path`] allows plain path segments only, never a query string.
pub fn records_search_path(campaign_id: &str, query: &str) -> Result<String, AccountError> {
    let bad = |m: &str| AccountError::new("invalid_input", m);
    if campaign_id.is_empty()
        || !campaign_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(bad("that request is not allowed"));
    }
    let query = query.trim();
    if query.chars().count() < 2 || query.chars().count() > 200 {
        return Err(bad("search for 2 to 200 characters"));
    }
    let mut encoded = String::new();
    for b in query.bytes() {
        if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
            encoded.push(b as char);
        } else {
            encoded.push_str(&format!("%{b:02X}"));
        }
    }
    Ok(format!(
        "/api/campaigns/{campaign_id}/recordings/search?q={encoded}&limit=20"
    ))
}

/// The one query string the relay allows: older chat, `chat?limit=50&before=1700000000000` (digits only).
fn is_chat_history(relative: &str) -> bool {
    let Some(rest) = relative.strip_prefix("chat?limit=") else {
        return false;
    };
    let Some((limit, before)) = rest.split_once("&before=") else {
        return false;
    };
    let digits = |s: &str| !s.is_empty() && s.len() <= 16 && s.chars().all(|c| c.is_ascii_digit());
    digits(limit) && digits(before)
}

pub fn relay_path(campaign_id: &str, relative: &str) -> Result<String, AccountError> {
    let bad = || AccountError::new("bad_path", "that request is not allowed");
    if is_chat_history(relative) {
        if !campaign_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
            || campaign_id.is_empty()
        {
            return Err(bad());
        }
        return Ok(format!("/api/campaigns/{campaign_id}/{relative}"));
    }
    let segments: Vec<&str> = relative.split('/').collect();
    let plain = |s: &str| {
        !s.is_empty()
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    };
    // An empty path is the campaign itself (`PATCH` renames it, describes it, flips Public/Private); the
    // server lets only the DM do that.
    if relative.is_empty() {
        if !plain(campaign_id) {
            return Err(bad());
        }
        return Ok(format!("/api/campaigns/{campaign_id}"));
    }
    if !segments.iter().all(|s| plain(s)) {
        return Err(bad());
    }
    match segments[0] {
        "soundboard" => Ok(format!("/api/{relative}")),
        area if RELAY_CAMPAIGN_AREAS.contains(&area) => {
            if !plain(campaign_id) {
                return Err(bad());
            }
            Ok(format!("/api/campaigns/{campaign_id}/{relative}"))
        }
        _ => Err(bad()),
    }
}

/// The largest picture the app will send (the server's own limit is the real gate).
pub const MAX_UPLOAD_BYTES: usize = 12 * 1024 * 1024;

/// `/api/campaigns/<id>/handouts/upload?title=…&kind=…&name=…`, with every value percent-encoded.
/// `kind` is one of `image`, `map`, `pdf`; the title must not be blank.
pub fn handout_upload_path(
    campaign_id: &str,
    title: &str,
    kind: &str,
    name: &str,
) -> Result<String, AccountError> {
    let bad = |m: &str| AccountError::new("invalid_input", m);
    if campaign_id.is_empty()
        || !campaign_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(bad("that request is not allowed"));
    }
    if !["image", "map", "pdf"].contains(&kind) {
        return Err(bad("a handout file is an image, a map or a PDF"));
    }
    let title = title.trim();
    if title.is_empty() || title.chars().count() > 200 {
        return Err(bad("give the handout a title of up to 200 characters"));
    }
    let mut url = url::Url::parse("http://x").expect("a constant URL parses");
    url.query_pairs_mut()
        .append_pair("title", title)
        .append_pair("kind", kind)
        .append_pair("name", &name.chars().take(200).collect::<String>());
    Ok(format!(
        "/api/campaigns/{campaign_id}/handouts/upload?{}",
        url.query().unwrap_or_default()
    ))
}

/// The largest DM-notes attachment the app will read into memory to send (the operator's own ceiling, default
/// 100 MB, is the real gate); only a sanity bound against a runaway file.
pub const MAX_GM_UPLOAD_BYTES: usize = 512 * 1024 * 1024;

/// `/api/campaigns/<id>/gm/notes/files?name=…`: an attachment to the DM's notes, the name percent-encoded.
pub fn gm_note_upload_path(campaign_id: &str, name: &str) -> Result<String, AccountError> {
    named_upload_path(campaign_id, "gm/notes/files", name)
}

/// `/api/campaigns/<id>/lore/sources?name=…`: a file added to Lore Import.
pub fn lore_upload_path(campaign_id: &str, name: &str) -> Result<String, AccountError> {
    named_upload_path(campaign_id, "lore/sources", name)
}

fn named_upload_path(campaign_id: &str, route: &str, name: &str) -> Result<String, AccountError> {
    if campaign_id.is_empty()
        || !campaign_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(AccountError::new(
            "invalid_input",
            "that request is not allowed",
        ));
    }
    let mut url = url::Url::parse("http://x").expect("a constant URL parses");
    url.query_pairs_mut()
        .append_pair("name", &name.chars().take(200).collect::<String>());
    Ok(format!(
        "/api/campaigns/{campaign_id}/{route}?{}",
        url.query().unwrap_or_default()
    ))
}

/// The largest sound clip the app will send (the server's own limit, 5 MB, is the real gate).
pub const MAX_SOUND_UPLOAD_BYTES: usize = 6 * 1024 * 1024;

/// `/api/soundboard/sounds/upload?name=…&category=…&filename=…` for a new sound, or, with `sound_id`,
/// `/api/soundboard/sounds/<id>/takes?filename=…` for one more take of it. Every value is percent-encoded.
pub fn sound_upload_path(
    sound_id: Option<&str>,
    name: &str,
    category: &str,
    filename: &str,
) -> Result<String, AccountError> {
    let bad = |m: &str| AccountError::new("invalid_input", m);
    let filename: String = filename.chars().take(200).collect();
    let mut url = url::Url::parse("http://x").expect("a constant URL parses");
    if let Some(id) = sound_id {
        if id.is_empty()
            || !id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return Err(bad("that request is not allowed"));
        }
        url.query_pairs_mut().append_pair("filename", &filename);
        return Ok(format!(
            "/api/soundboard/sounds/{id}/takes?{}",
            url.query().unwrap_or_default()
        ));
    }
    if !["effect", "ambience", "music"].contains(&category) {
        return Err(bad("a sound is an effect, ambience or music"));
    }
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 120 {
        return Err(bad("give the sound a name of up to 120 characters"));
    }
    url.query_pairs_mut()
        .append_pair("name", name)
        .append_pair("category", category)
        .append_pair("filename", &filename);
    Ok(format!(
        "/api/soundboard/sounds/upload?{}",
        url.query().unwrap_or_default()
    ))
}

/// `/api/campaigns/<id>/handouts/<handout>/images?name=…`: one more picture for a picture handout.
pub fn handout_image_path(
    campaign_id: &str,
    handout_id: &str,
    name: &str,
) -> Result<String, AccountError> {
    let plain = |s: &str| {
        !s.is_empty()
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    };
    if !plain(campaign_id) || !plain(handout_id) {
        return Err(AccountError::new(
            "invalid_input",
            "that request is not allowed",
        ));
    }
    let mut url = url::Url::parse("http://x").expect("a constant URL parses");
    url.query_pairs_mut()
        .append_pair("name", &name.chars().take(200).collect::<String>());
    Ok(format!(
        "/api/campaigns/{campaign_id}/handouts/{handout_id}/images?{}",
        url.query().unwrap_or_default()
    ))
}

/// `play.example.com` → `https://play.example.com`; trailing slashes dropped. Plain `http://` is
/// accepted only because a LAN/dev server may not have a certificate; the caller shows what it got.
pub fn normalise_server(input: &str) -> Result<String, String> {
    let input = input.trim();
    if input.is_empty() {
        return Err("enter the server address".into());
    }
    let (scheme, host) = input.split_once("://").unwrap_or(("https", input));
    if scheme != "https" && scheme != "http" {
        return Err("the server address must start with https:// or http://".into());
    }
    let host = host.trim_end_matches('/');
    if host.is_empty() {
        return Err("the server address has no host".into());
    }
    let authority = host.split('/').next().unwrap_or("");
    if !is_host_and_port(authority) {
        return Err("that does not look like a server address".into());
    }
    Ok(format!("{scheme}://{host}"))
}

/// `name`, `name:port`, an IPv4 address, or `[v6]` / `[v6]:port` — and nothing else.
fn is_host_and_port(authority: &str) -> bool {
    let (host, port) = match authority.strip_prefix('[') {
        Some(rest) => match rest.split_once(']') {
            Some((v6, tail)) => (
                if v6.is_empty() || !v6.chars().all(|c| c.is_ascii_hexdigit() || c == ':') {
                    return false;
                } else {
                    "v6"
                },
                tail.strip_prefix(':'),
            ),
            None => return false,
        },
        None => match authority.rsplit_once(':') {
            Some((h, p)) => (h, Some(p)),
            None => (authority, None),
        },
    };
    let host_ok = host == "v6"
        || (!host.is_empty()
            && host
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-'));
    let port_ok =
        port.is_none_or(|p| !p.is_empty() && p.len() <= 5 && p.chars().all(|c| c.is_ascii_digit()));
    host_ok && port_ok
}

/// `GET /api/campaigns`: the tables the person is in, and whether they may make a new one (a server that predates the
/// flag says nothing, which reads as allowed: it still refuses after submit).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CampaignList {
    pub items: Vec<CampaignItem>,
    pub can_create: bool,
}

/// A count the server sent (0 when it is missing, as from an older server).
fn count(item: &Value, key: &str) -> u32 {
    item.get(key)
        .and_then(Value::as_u64)
        .and_then(|n| u32::try_from(n).ok())
        .unwrap_or(0)
}

pub fn parse_campaign_list(body: &Value) -> CampaignList {
    let items = body
        .get("campaigns")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    Some(CampaignItem {
                        id: item.pointer("/campaign/id")?.as_str()?.to_string(),
                        name: item.pointer("/campaign/name")?.as_str()?.to_string(),
                        role: item.get("role")?.as_str()?.to_string(),
                        description: item
                            .pointer("/campaign/description")
                            .and_then(Value::as_str)
                            .unwrap_or_default()
                            .to_string(),
                        allow_join: item
                            .pointer("/campaign/allowJoin")
                            .and_then(Value::as_bool)
                            .unwrap_or(true),
                        bard: item
                            .pointer("/campaign/bard")
                            .and_then(Value::as_str)
                            .unwrap_or("tavern")
                            .to_string(),
                        dm_name: item
                            .get("dmName")
                            .and_then(Value::as_str)
                            .map(str::to_string),
                        dm_user_id: item
                            .get("dmUserId")
                            .and_then(Value::as_str)
                            .map(str::to_string),
                        dm_avatar_url: item
                            .get("dmAvatarUrl")
                            .and_then(Value::as_str)
                            .map(str::to_string),
                        player_count: item
                            .get("playerCount")
                            .and_then(Value::as_u64)
                            .and_then(|n| u32::try_from(n).ok()),
                        unread_chat: count(item, "unreadChat"),
                        unread_whispers: count(item, "unreadWhispers"),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    CampaignList {
        items,
        can_create: body
            .get("canCreateCampaign")
            .and_then(Value::as_bool)
            .unwrap_or(true),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CampaignItem {
    pub id: String,
    pub name: String,
    pub role: String,
    /// The DM's markdown description; empty when there is none (and for a server that predates it).
    #[serde(default)]
    pub description: String,
    /// Public (listed to other players, takes join requests) or Private. Invite links work either way.
    #[serde(default = "public_by_default")]
    pub allow_join: bool,
    /// The preset bard that tells this campaign's sessions (an id from the shared list); the Tavern Bard for a server
    /// that predates the setting.
    #[serde(default = "default_bard")]
    pub bard: String,
    /// The DM's name, for the switcher; absent from a server that predates it.
    #[serde(default)]
    pub dm_name: Option<String>,
    /// Who the DM is, so the switcher can leave them out of a session's player answers; absent from an older server.
    #[serde(default)]
    pub dm_user_id: Option<String>,
    /// The DM's picture; absent when they have none or the server predates it (the switcher shows initials).
    #[serde(default)]
    pub dm_avatar_url: Option<String>,
    /// How many players sit at the table (the DM is not counted); absent from an older server.
    #[serde(default)]
    pub player_count: Option<u32>,
    /// New public chat lines since this account last read the table's chat (capped by the server); 0 from an older server.
    #[serde(default)]
    pub unread_chat: u32,
    /// New whispers to this account since they last read it.
    #[serde(default)]
    pub unread_whispers: u32,
}

fn default_bard() -> String {
    "tavern".into()
}

fn public_by_default() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LoginOutcome {
    pub session_token: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub user_id: String,
}

/// A browser-approved sign-in in progress: show `user_code`, open `approve_url`, poll with the secret.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeviceStart {
    pub request_id: String,
    pub user_code: String,
    pub poll_secret: String,
    /// Epoch milliseconds, as the server sends it (a JSON number).
    pub expires_at: i64,
    pub approve_url: String,
}

/// Link and device codes: 8 characters from this alphabet (no 0/1/I/L/O/U), shown as `ABCD-2345`.
const CODE_ALPHABET: &str = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/// The canonical 8-character form of a typed or linked code (upper case, no `-` or spaces), or `None`
/// if it is not exactly 8 alphabet characters.
pub fn normalise_link_code(input: &str) -> Option<String> {
    let code: String = input
        .chars()
        .filter(|c| *c != '-' && !c.is_whitespace())
        .map(|c| c.to_ascii_uppercase())
        .collect();
    (code.len() == 8 && code.chars().all(|c| CODE_ALPHABET.contains(c))).then_some(code)
}

/// Percent-encodes a URL query component: everything but unreserved characters becomes `%XX`, so
/// nothing in a value can add a parameter (`&`) or a fragment (`#`).
pub fn percent_encode_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// A failure shown to the player: a stable `code` the panel can branch on and a readable message.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct AccountError {
    pub code: String,
    pub message: String,
}

impl AccountError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
        }
    }
}

/// Thin HTTP client for the few REST calls the app makes. Everything live goes over the WebSocket.
pub struct AccountClient {
    http: reqwest::Client,
    base: String,
}

impl AccountClient {
    pub fn new(base: &str) -> Self {
        Self {
            http: reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(15))
                .user_agent(user_agent_for(
                    env!("CARGO_PKG_VERSION"),
                    os_name().as_deref(),
                    std::env::consts::ARCH,
                ))
                // Tells the server which protocol this app speaks; a mismatch comes back as 426 and
                // surfaces as the `update_required` error (see `read`).
                .default_headers(reqwest::header::HeaderMap::from_iter([(
                    reqwest::header::HeaderName::from_static(crate::consts::PROTOCOL_HEADER),
                    reqwest::header::HeaderValue::from(crate::consts::PROTOCOL_VERSION),
                )]))
                .build()
                .expect("reqwest client"),
            base: base.trim_end_matches('/').to_string(),
        }
    }

    async fn read(response: reqwest::Response) -> Result<Value, AccountError> {
        let status = response.status();
        let body: Value = response.json().await.unwrap_or(Value::Null);
        if status.is_success() {
            return Ok(body);
        }
        let code = body.get("error").and_then(Value::as_str).unwrap_or("error");
        let message = body
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("the server refused the request");
        Err(AccountError::new(code, message))
    }

    /// The server's own version from the public `GET /api/version`. `None` on any failure, including a
    /// server old enough to lack the route: the check is advice, so it must never raise an error.
    pub async fn server_version(&self) -> Option<String> {
        let body = self.server_info().await?;
        body.get("version")?.as_str().map(str::to_string)
    }

    /// The whole body of the public `GET /api/version`: `version`, `protocol` and, from protocol 7, `features`
    /// (what the server runs). `None` on any failure.
    pub async fn server_info(&self) -> Option<Value> {
        let response = self
            .http
            .get(format!("{}/api/version", self.base))
            .timeout(std::time::Duration::from_secs(5))
            .send()
            .await
            .ok()?;
        Self::read(response).await.ok()
    }

    fn unreachable(err: reqwest::Error) -> AccountError {
        AccountError::new(
            "unreachable",
            format!("could not reach the server: {}", err.without_url()),
        )
    }

    pub async fn login(&self, email: &str, password: &str) -> Result<LoginOutcome, AccountError> {
        let response = self
            .http
            .post(format!("{}/api/auth/login", self.base))
            .json(&json!({ "email": email.trim(), "password": password, "deviceLabel": device_label() }))
            .send()
            .await
            .map_err(Self::unreachable)?;
        Self::outcome(Self::read(response).await?)
    }

    /// What the server offers beyond a password: `{ "oidc": bool, "mail": bool }`.
    pub async fn providers(&self) -> Result<Value, AccountError> {
        let response = self
            .http
            .get(format!("{}/api/auth/providers", self.base))
            .send()
            .await
            .map_err(Self::unreachable)?;
        Self::read(response).await
    }

    /// Asks the server to email a one-time sign-in code. The server answers the same whether or not the
    /// address has an account (and whether or not it can send mail), so this reveals nothing.
    pub async fn request_code(&self, email: &str) -> Result<(), AccountError> {
        let response = self
            .http
            .post(format!("{}/api/auth/magic-link", self.base))
            .json(&json!({ "email": email.trim(), "purpose": "signin" }))
            .send()
            .await
            .map_err(Self::unreachable)?;
        Self::read(response).await.map(|_| ())
    }

    /// Signs in with a one-time code (from email, or handed over by the DM or operator).
    pub async fn redeem_code(&self, code: &str) -> Result<LoginOutcome, AccountError> {
        let response = self
            .http
            .post(format!("{}/api/auth/magic-link/redeem", self.base))
            .json(&json!({ "token": code.trim(), "deviceLabel": device_label() }))
            .send()
            .await
            .map_err(Self::unreachable)?;
        Self::outcome(Self::read(response).await?)
    }

    /// Starts a device sign-in: the server hands back a short code to approve in a browser.
    pub async fn device_start(&self) -> Result<DeviceStart, AccountError> {
        let response = self
            .http
            .post(format!("{}/api/auth/device", self.base))
            .json(&json!({ "deviceLabel": device_label() }))
            .send()
            .await
            .map_err(Self::unreachable)?;
        // Servers before 0.4 have no device sign-in, and they never stop an app by protocol (the header
        // is new in 0.4), so a 404 here is the only sign the server is the older side.
        if response.status() == reqwest::StatusCode::NOT_FOUND {
            return Err(AccountError::new(
                "server_too_old",
                "this server is older than the app — ask the person who runs it to update the server",
            ));
        }
        let body = Self::read(response).await?;
        let field = |name: &str| {
            body.get(name)
                .and_then(Value::as_str)
                .map(str::to_string)
                .ok_or_else(|| AccountError::new("bad_response", "the server sent no device code"))
        };
        let user_code = field("userCode")?;
        let expires_at = body
            .get("expiresAt")
            .and_then(Value::as_i64)
            .ok_or_else(|| AccountError::new("bad_response", "the server sent no expiry"))?;
        Ok(DeviceStart {
            request_id: field("requestId")?,
            poll_secret: field("pollSecret")?,
            expires_at,
            approve_url: format!(
                "{}/connect?c={}",
                self.base,
                percent_encode_component(&user_code)
            ),
            user_code,
        })
    }

    /// `None` while the browser has not approved yet; the login once it has (delivered exactly once).
    /// Any failure (unknown, expired, wrong secret, already delivered) is the single error `expired`.
    pub async fn device_poll(
        &self,
        request_id: &str,
        poll_secret: &str,
    ) -> Result<Option<LoginOutcome>, AccountError> {
        let response = self
            .http
            .post(format!("{}/api/auth/device/poll", self.base))
            .json(&json!({ "requestId": request_id, "pollSecret": poll_secret }))
            .send()
            .await
            .map_err(Self::unreachable)?;
        let pending = response.status() == reqwest::StatusCode::ACCEPTED;
        let body = match Self::read(response).await {
            Ok(body) => body,
            Err(err) if err.code == "invalid_token" => {
                return Err(AccountError::new(
                    "expired",
                    "that sign-in request has expired — start again",
                ))
            }
            Err(err) => return Err(err),
        };
        if pending || body.get("pending").and_then(Value::as_bool) == Some(true) {
            return Ok(None);
        }
        Self::outcome(body).map(Some)
    }

    /// The session and profile out of a login or code-redeem reply.
    fn outcome(body: Value) -> Result<LoginOutcome, AccountError> {
        let token = body
            .get("sessionToken")
            .and_then(Value::as_str)
            .ok_or_else(|| AccountError::new("bad_response", "the server sent no session"))?
            .to_string();
        if body.get("needsConsent").and_then(Value::as_bool) == Some(true) {
            // The app has no consent screen: a changed notice is accepted on the web sign-in page
            // (`/connect` shows it before approving). The delivery is spent, so this is final.
            return Err(AccountError::new(
                "consent_required",
                "the recording notice has changed — sign in on the web page to accept it, then connect again",
            ));
        }
        let user = body.get("user").cloned().unwrap_or(Value::Null);
        Ok(LoginOutcome {
            session_token: token,
            display_name: user
                .get("displayName")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
            avatar_url: user
                .get("avatarUrl")
                .and_then(Value::as_str)
                .map(str::to_string),
            user_id: user
                .get("id")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
        })
    }

    pub async fn campaigns(&self, token: &str) -> Result<CampaignList, AccountError> {
        let response = self
            .http
            .get(format!("{}/api/campaigns", self.base))
            .bearer_auth(token)
            .send()
            .await
            .map_err(Self::unreachable)?;
        let body = Self::read(response).await?;
        Ok(parse_campaign_list(&body))
    }

    /// `(livekit url, token)` for the campaign's room.
    pub async fn voice_token(
        &self,
        token: &str,
        campaign_id: &str,
    ) -> Result<(String, String), AccountError> {
        let response = self
            .http
            .post(format!(
                "{}/api/campaigns/{campaign_id}/voice-token",
                self.base
            ))
            .bearer_auth(token)
            .send()
            .await
            .map_err(Self::unreachable)?;
        let body = Self::read(response).await?;
        let get = |key: &str| body.get(key).and_then(Value::as_str).map(str::to_string);
        match (get("url"), get("token")) {
            (Some(url), Some(token)) => Ok((url, token)),
            _ => Err(AccountError::new(
                "bad_response",
                "the server sent no voice token",
            )),
        }
    }

    /// Start, pause, resume or stop the campaign's recording. The server checks the caller is the DM
    /// and tells every client, which plays its own local cue — so nothing else is needed here.
    pub async fn recording_action(
        &self,
        token: &str,
        campaign_id: &str,
        action: &str,
    ) -> Result<(), AccountError> {
        let response = self
            .http
            .post(format!(
                "{}/api/campaigns/{campaign_id}/recording",
                self.base
            ))
            .bearer_auth(token)
            .json(&json!({ "action": action }))
            .send()
            .await
            .map_err(Self::unreachable)?;
        Self::read(response).await.map(|_| ())
    }

    /// A relayed call for a panel (see [`relay_path`]). 204 and empty bodies come back as `null`.
    pub async fn relay(
        &self,
        token: &str,
        method: &str,
        path: &str,
        body: Option<Value>,
    ) -> Result<Value, AccountError> {
        let method = reqwest::Method::from_bytes(method.as_bytes())
            .map_err(|_| AccountError::new("bad_method", "unsupported method"))?;
        let mut request = self
            .http
            .request(method, format!("{}{path}", self.base))
            .bearer_auth(token);
        if let Some(body) = body {
            request = request.json(&body);
        }
        let response = request.send().await.map_err(Self::unreachable)?;
        Self::read(response).await
    }

    /// Sends a picture or PDF to the server as a raw body (the server decides its type from the bytes).
    pub async fn upload(
        &self,
        token: &str,
        path: &str,
        bytes: Vec<u8>,
    ) -> Result<Value, AccountError> {
        let response = self
            .http
            .post(format!("{}{path}", self.base))
            .bearer_auth(token)
            .header("content-type", "application/octet-stream")
            .body(bytes)
            .send()
            .await
            .map_err(Self::unreachable)?;
        Self::read(response).await
    }

    /// A file (handout image, sound clip) as `(mime, bytes)`, capped so a bad server can't fill memory.
    pub async fn fetch_file(
        &self,
        token: &str,
        path: &str,
    ) -> Result<(String, Vec<u8>), AccountError> {
        const MAX: u64 = 12 * 1024 * 1024;
        let response = self
            .http
            .get(format!("{}{path}", self.base))
            .bearer_auth(token)
            .send()
            .await
            .map_err(Self::unreachable)?;
        if !response.status().is_success() {
            return Err(Self::read(response)
                .await
                .err()
                .unwrap_or_else(|| AccountError::new("error", "the server refused the request")));
        }
        if response.content_length().is_some_and(|n| n > MAX) {
            return Err(AccountError::new("too_large", "that file is too large"));
        }
        let mime = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("application/octet-stream")
            .to_string();
        let bytes = response.bytes().await.map_err(Self::unreachable)?;
        if bytes.len() as u64 > MAX {
            return Err(AccountError::new("too_large", "that file is too large"));
        }
        Ok((mime, bytes.to_vec()))
    }

    /// A public file (no sign-in), as `(mime, bytes)`: `Ok(None)` when the server has no such file (404). Capped like
    /// `fetch_file`, so a bad server can't fill memory.
    pub async fn fetch_public(
        &self,
        path: &str,
    ) -> Result<Option<(String, Vec<u8>)>, AccountError> {
        const MAX: u64 = 8 * 1024 * 1024;
        let response = self
            .http
            .get(format!("{}{path}", self.base))
            .timeout(std::time::Duration::from_secs(30))
            .send()
            .await
            .map_err(Self::unreachable)?;
        if response.status() == reqwest::StatusCode::NOT_FOUND {
            return Ok(None);
        }
        if !response.status().is_success() {
            return Err(AccountError::new("error", "the server refused the request"));
        }
        if response.content_length().is_some_and(|n| n > MAX) {
            return Err(AccountError::new("too_large", "that file is too large"));
        }
        let mime = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("application/octet-stream")
            .to_string();
        // Read in pieces and stop at the cap: a server that lies about (or omits) its length cannot make us hold more than MAX.
        let mut response = response;
        let mut bytes: Vec<u8> = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(Self::unreachable)? {
            if (bytes.len() + chunk.len()) as u64 > MAX {
                return Err(AccountError::new("too_large", "that file is too large"));
            }
            bytes.extend_from_slice(&chunk);
        }
        Ok(Some((mime, bytes)))
    }

    pub async fn logout(&self, token: &str) {
        let _ = self
            .http
            .post(format!("{}/api/auth/logout", self.base))
            .bearer_auth(token)
            .send()
            .await;
    }
}

/// What the Devices list shows for this app: it is "Desktop" there (the server adds the operating system from the
/// user agent), not the old "Tray app".
fn device_label() -> String {
    "Desktop".to_string()
}

/// `vtt-chat-app/<version> (<operating system>; <architecture>)`: the server reads the system out of the brackets to
/// tell this device from the others in the Devices list (nothing else about the machine is sent).
pub fn user_agent_for(version: &str, os: Option<&str>, arch: &str) -> String {
    format!(
        "vtt-chat-app/{version} ({}; {arch})",
        os.unwrap_or(std::env::consts::OS)
    )
}

/// "Ubuntu 26.04" from the text of `/etc/os-release` (NAME and VERSION_ID), or just the name when it has no version.
pub fn os_name_from_release(text: &str) -> Option<String> {
    let field = |key: &str| {
        text.lines().find_map(|line| {
            let value = line.strip_prefix(key)?.strip_prefix('=')?;
            Some(value.trim().trim_matches('"').to_string()).filter(|v| !v.is_empty())
        })
    };
    let name = field("NAME")?;
    Some(match field("VERSION_ID") {
        Some(version) => format!("{name} {version}"),
        None => name,
    })
}

/// This machine's operating system and version, as well as it can be told cheaply: `/etc/os-release` on Linux, the
/// compile-time name elsewhere (macOS and Windows versions need a system call and are left to a later patch).
fn os_name() -> Option<String> {
    if cfg!(target_os = "linux") {
        return std::fs::read_to_string("/etc/os-release")
            .ok()
            .and_then(|text| os_name_from_release(&text));
    }
    match std::env::consts::OS {
        "macos" => Some("macOS".to_string()),
        "windows" => Some("Windows".to_string()),
        _ => None,
    }
}

/// The panel-facing summary: never includes the token.
pub fn status_json(saved: &Saved, campaigns: &[CampaignItem], can_create: bool) -> Value {
    json!({
        "signedIn": saved.session_token.is_some(),
        "server": saved.server,
        "campaignId": saved.campaign_id,
        "userId": saved.user_id,
        "displayName": saved.display_name,
        "avatarUrl": saved.avatar_url,
        "campaigns": campaigns,
        "canCreateCampaign": can_create,
    })
}

pub fn data_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    use tauri::Manager;
    app.path().app_data_dir().ok()
}

#[cfg(test)]
#[path = "../test/account.rs"]
mod tests;
