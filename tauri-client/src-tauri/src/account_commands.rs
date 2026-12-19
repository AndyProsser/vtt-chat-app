//! The panel-facing account commands, and the silent resume on launch. State lives here (not in a
//! panel): a panel only asks and renders. See [`crate::account`] for why HTTP is done in Rust.

use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::account::{
    data_dir, normalise_link_code, normalise_server, percent_encode_component, relay_path,
    status_json, AccountClient, AccountError, CampaignItem, DeviceStart, LoginOutcome, Saved,
};
use crate::session::{end_session, start_session, SessionState};

pub const ACCOUNT_ERROR_EVENT: &str = "account:error";
/// Sign-in, sign-out, campaign choice or a revoked/expired session: windows re-read `account_status`.
pub const ACCOUNT_CHANGED_EVENT: &str = "account:changed";

fn notify_changed(app: &AppHandle) {
    let _ = app.emit(ACCOUNT_CHANGED_EVENT, ());
}

#[derive(Default)]
struct Inner {
    saved: Saved,
    campaigns: Vec<CampaignItem>,
    /// The server said this account may not make a new campaign (false until told, so older servers stay allowed).
    creation_refused: bool,
}

#[derive(Default)]
pub struct AccountState(tokio::sync::Mutex<Inner>);

fn persist(app: &AppHandle, saved: &Saved) {
    if let Some(dir) = data_dir(app) {
        if let Err(err) = saved.save(&dir) {
            eprintln!("[src-tauri] could not save the account: {err}");
        }
    }
}

fn error(code: &str, message: &str) -> AccountError {
    AccountError {
        code: code.into(),
        message: message.into(),
    }
}

/// Starts the live session for `campaign_id` (chat, presence, the consent flow). It does not join voice:
/// the player is Offline until they choose Online (status.rs).
async fn go_live(
    app: &AppHandle,
    sessions: &SessionState,
    server: &str,
    token: &str,
    campaign_id: &str,
) -> Result<(), AccountError> {
    start_session(
        app.clone(),
        sessions,
        server.to_string(),
        token.to_string(),
        campaign_id.to_string(),
    )
    .await
    .map_err(|m| error("session", &m))?;

    Ok(())
}

/// Env switch for the password / email-code / SSO forms, which are developer tools: players connect
/// through the browser (APP-SIGN-IN.md).
const DEV_SIGNIN_ENV: &str = "VTT_DEV_SIGNIN";

/// Dev mode is on only for exactly `1`. The reader is a parameter so it can be tested.
fn dev_signin_from(value: Option<&str>) -> bool {
    value == Some("1")
}

fn dev_signin_enabled_now() -> bool {
    dev_signin_from(std::env::var(DEV_SIGNIN_ENV).ok().as_deref())
}

/// The gate every password-path command passes before touching the network.
fn require_dev(enabled: bool) -> Result<(), AccountError> {
    if enabled {
        Ok(())
    } else {
        Err(error(
            "dev_only",
            "password sign-in is only available in developer mode",
        ))
    }
}

#[tauri::command]
pub fn dev_signin_enabled() -> bool {
    dev_signin_enabled_now()
}

#[tauri::command]
pub async fn account_status(state: State<'_, AccountState>) -> Result<Value, AccountError> {
    let inner = state.0.lock().await;
    Ok(status_json(
        &inner.saved,
        &inner.campaigns,
        !inner.creation_refused,
    ))
}

#[tauri::command]
pub async fn account_sign_in(
    app: AppHandle,
    state: State<'_, AccountState>,
    sessions: State<'_, SessionState>,
    server: String,
    email: String,
    password: String,
) -> Result<Value, AccountError> {
    require_dev(dev_signin_enabled_now())?;
    let server = normalise_server(&server).map_err(|m| error("invalid_server", &m))?;
    let client = AccountClient::new(&server);
    let login = client.login(&email, &password).await?;
    finish_sign_in(&app, &state, &sessions, server, login).await
}

/// Which optional sign-in methods this server offers: `{ oidc, mail }`.
#[tauri::command]
pub async fn auth_providers(server: String) -> Result<Value, AccountError> {
    let server = normalise_server(&server).map_err(|m| error("invalid_server", &m))?;
    AccountClient::new(&server).providers().await
}

/// Opens the server's single sign-on page in the system browser. The address is built here from the
/// server the player typed, so the webview cannot ask for any other page to be opened.
#[tauri::command]
pub async fn account_open_sso(app: AppHandle, server: String) -> Result<(), AccountError> {
    use tauri_plugin_opener::OpenerExt;
    require_dev(dev_signin_enabled_now())?;
    let server = normalise_server(&server).map_err(|m| error("invalid_server", &m))?;
    app.opener()
        .open_url(format!("{server}/api/auth/oidc/"), None::<&str>)
        .map_err(|_| error("open_failed", "could not open your browser"))
}

/// The page where a signed-in browser approves a device code. Built from the typed server and a
/// code that must have the code shape, with the code percent-encoded: no other page can be named.
fn connect_page_url(server: &str, user_code: &str) -> Result<String, AccountError> {
    let server = normalise_server(server).map_err(|m| error("invalid_server", &m))?;
    let code = normalise_link_code(user_code)
        .ok_or_else(|| error("invalid_code", "that code is not the right shape"))?;
    let shown = format!("{}-{}", &code[..4], &code[4..]);
    Ok(format!(
        "{server}/connect?c={}",
        percent_encode_component(&shown)
    ))
}

/// Opens the browser approval page for a device code in the system browser. Works in every mode;
/// the address is built here, so the webview cannot ask for any other page to be opened.
#[tauri::command]
pub async fn account_open_connect(
    app: AppHandle,
    server: String,
    user_code: String,
) -> Result<(), AccountError> {
    use tauri_plugin_opener::OpenerExt;
    let url = connect_page_url(&server, &user_code)?;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|_| error("open_failed", "could not open your browser"))
}

/// The web app's home page for a typed server: `{origin}/` and nothing else. A server address that
/// carries a path is refused, so this can only ever name the root page of an http(s) server.
fn home_page_url(server: &str) -> Result<String, AccountError> {
    let server = normalise_server(server).map_err(|m| error("invalid_server", &m))?;
    let after_scheme = server.split_once("://").map_or("", |(_, rest)| rest);
    if after_scheme.contains('/') {
        return Err(error(
            "invalid_server",
            "enter just the server address, without a page path",
        ));
    }
    Ok(format!("{server}/"))
}

/// Opens the server's web app home page in the system browser, where the player signs in or joins
/// and then presses "Open VTT Chat". Built here from the typed server, so the webview cannot ask for
/// any other page to be opened.
#[tauri::command]
pub async fn account_open_home(app: AppHandle, server: String) -> Result<(), AccountError> {
    use tauri_plugin_opener::OpenerExt;
    let url = home_page_url(&server)?;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|_| error("open_failed", "could not open your browser"))
}

/// Emails a one-time sign-in code. Always succeeds from the player's side when the server is reachable:
/// whether the address has an account, or the server can send mail, is not revealed.
#[tauri::command]
pub async fn account_request_code(server: String, email: String) -> Result<(), AccountError> {
    require_dev(dev_signin_enabled_now())?;
    let server = normalise_server(&server).map_err(|m| error("invalid_server", &m))?;
    AccountClient::new(&server).request_code(&email).await
}

/// Signs in with a one-time code.
#[tauri::command]
pub async fn account_sign_in_code(
    app: AppHandle,
    state: State<'_, AccountState>,
    sessions: State<'_, SessionState>,
    server: String,
    code: String,
) -> Result<Value, AccountError> {
    require_dev(dev_signin_enabled_now())?;
    let server = normalise_server(&server).map_err(|m| error("invalid_server", &m))?;
    let login = AccountClient::new(&server).redeem_code(&code).await?;
    finish_sign_in(&app, &state, &sessions, server, login).await
}

/// The longest one-time code the server accepts at `/api/auth/magic-link/redeem`.
const MAX_TYPED_CODE_BYTES: usize = 256;

/// What the typed-code box sends. A short link code (`abcd 2345`, `ABCD-2345`) goes in its canonical
/// 8-character form; anything else (a `vtt-admin user code` token, an emailed code, the SSO callback's
/// code) goes as typed, trimmed, and the server decides. Only empty or over-long input is refused here.
fn typed_connect_code(input: &str) -> Result<String, AccountError> {
    let trimmed = input.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_TYPED_CODE_BYTES {
        return Err(error("invalid_code", "that is not a code"));
    }
    Ok(normalise_link_code(trimmed).unwrap_or_else(|| trimmed.to_string()))
}

/// Connects with any one-time code: a link code from the join page or a connect link, a code from
/// `vtt-admin user code`, an emailed code, or the code the SSO page shows. Works in every mode: it is
/// not a password path, and the server validates the code.
#[tauri::command]
pub async fn account_connect_with_code(
    app: AppHandle,
    state: State<'_, AccountState>,
    sessions: State<'_, SessionState>,
    server: String,
    code: String,
) -> Result<Value, AccountError> {
    let server = normalise_server(&server).map_err(|m| error("invalid_server", &m))?;
    let code = typed_connect_code(&code)?;
    let login = AccountClient::new(&server).redeem_code(&code).await?;
    finish_sign_in(&app, &state, &sessions, server, login).await
}

/// Starts a browser-approved sign-in; the panel shows the code, opens `approveUrl`, and polls.
#[tauri::command]
pub async fn account_device_start(server: String) -> Result<DeviceStart, AccountError> {
    let server = normalise_server(&server).map_err(|m| error("invalid_server", &m))?;
    AccountClient::new(&server).device_start().await
}

/// One poll of a device sign-in: `null` while pending, the account status once approved.
#[tauri::command]
pub async fn account_device_poll(
    app: AppHandle,
    state: State<'_, AccountState>,
    sessions: State<'_, SessionState>,
    server: String,
    request_id: String,
    poll_secret: String,
) -> Result<Option<Value>, AccountError> {
    let server = normalise_server(&server).map_err(|m| error("invalid_server", &m))?;
    let Some(login) = AccountClient::new(&server)
        .device_poll(&request_id, &poll_secret)
        .await?
    else {
        return Ok(None);
    };
    finish_sign_in(&app, &state, &sessions, server, login)
        .await
        .map(Some)
}

/// Saves the new session, lists the campaigns, and goes live in the only one (if there is just one).
async fn finish_sign_in(
    app: &AppHandle,
    state: &State<'_, AccountState>,
    sessions: &State<'_, SessionState>,
    server: String,
    login: LoginOutcome,
) -> Result<Value, AccountError> {
    let client = AccountClient::new(&server);
    let list = client.campaigns(&login.session_token).await?;
    let campaigns = list.items;

    let mut inner = state.0.lock().await;
    inner.saved = Saved {
        server: Some(server.clone()),
        session_token: Some(login.session_token.clone()),
        user_id: Some(login.user_id.clone()),
        display_name: Some(login.display_name.clone()),
        avatar_url: login.avatar_url.clone(),
        // A single campaign needs no picker.
        campaign_id: (campaigns.len() == 1).then(|| campaigns[0].id.clone()),
    };
    inner.campaigns = campaigns;
    inner.creation_refused = !list.can_create;
    persist(app, &inner.saved);

    if let Some(campaign_id) = inner.saved.campaign_id.clone() {
        go_live(app, sessions, &server, &login.session_token, &campaign_id).await?;
    }
    notify_changed(app);
    Ok(status_json(
        &inner.saved,
        &inner.campaigns,
        !inner.creation_refused,
    ))
}

/// The DM cannot leave a campaign that is recording: the recording is their session. Players come and go.
fn switch_blocked(current_role: Option<&str>, recording_open: bool) -> bool {
    recording_open && current_role == Some("dm")
}

/// Makes `campaign_id` the live campaign: leaves the current one (chat link and voice room) first, so
/// switching never leaves a second voice connection behind, then joins the new one.
async fn switch_to(
    app: &AppHandle,
    sessions: &SessionState,
    inner: &mut Inner,
    campaign_id: &str,
) -> Result<(), AccountError> {
    let (Some(server), Some(token)) = (
        inner.saved.server.clone(),
        inner.saved.session_token.clone(),
    ) else {
        return Err(error("signed_out", "sign in first"));
    };
    if !inner.campaigns.iter().any(|c| c.id == campaign_id) {
        return Err(error("unknown_campaign", "you are not in that campaign"));
    }
    let role = inner
        .saved
        .campaign_id
        .as_deref()
        .filter(|current| *current != campaign_id)
        .and_then(|current| inner.campaigns.iter().find(|c| c.id == current))
        .map(|c| c.role.as_str());
    let recording_open = app
        .state::<std::sync::Mutex<crate::session::TrayModel>>()
        .lock()
        .unwrap()
        .recording_open();
    if switch_blocked(role, recording_open) {
        return Err(error(
            "recording_active",
            "A recording is running. Stop it before switching campaigns.",
        ));
    }
    teardown(app, sessions).await;
    inner.saved.campaign_id = Some(campaign_id.to_string());
    persist(app, &inner.saved);
    go_live(app, sessions, &server, &token, campaign_id).await?;
    notify_changed(app);
    Ok(())
}

#[tauri::command]
pub async fn account_select_campaign(
    app: AppHandle,
    state: State<'_, AccountState>,
    sessions: State<'_, SessionState>,
    campaign_id: String,
) -> Result<Value, AccountError> {
    let mut inner = state.0.lock().await;
    switch_to(&app, &sessions, &mut inner, &campaign_id).await?;
    Ok(status_json(
        &inner.saved,
        &inner.campaigns,
        !inner.creation_refused,
    ))
}

/// Joins a campaign with an invite code, or creates one (the server decides who may create), then
/// switches to it. `action` is `join` (value = the code), `create` (value = the name) or `refresh`
/// (re-read the list after leaving a campaign or a DM swap; if the current campaign is gone, move to
/// another or to none).
#[tauri::command]
pub async fn account_add_campaign(
    app: AppHandle,
    state: State<'_, AccountState>,
    sessions: State<'_, SessionState>,
    action: String,
    value: String,
) -> Result<Value, AccountError> {
    if action == "refresh" {
        let mut inner = state.0.lock().await;
        let (Some(server), Some(token)) = (
            inner.saved.server.clone(),
            inner.saved.session_token.clone(),
        ) else {
            return Err(error("signed_out", "sign in first"));
        };
        let list = AccountClient::new(&server).campaigns(&token).await?;
        inner.campaigns = list.items;
        inner.creation_refused = !list.can_create;
        let current = inner.saved.campaign_id.clone();
        let still_there = current
            .as_ref()
            .is_some_and(|id| inner.campaigns.iter().any(|c| &c.id == id));
        if !still_there && current.is_some() {
            match inner.campaigns.first().map(|c| c.id.clone()) {
                Some(next) => switch_to(&app, &sessions, &mut inner, &next).await?,
                None => {
                    teardown(&app, &sessions).await;
                    inner.saved.campaign_id = None;
                    persist(&app, &inner.saved);
                    notify_changed(&app);
                }
            }
        } else {
            notify_changed(&app);
        }
        return Ok(status_json(
            &inner.saved,
            &inner.campaigns,
            !inner.creation_refused,
        ));
    }
    let (path, body, id_at) = match action.as_str() {
        "join" => (
            "/api/campaigns/join",
            serde_json::json!({ "code": value.trim() }),
            "/membership/campaignId",
        ),
        "create" => (
            "/api/campaigns",
            serde_json::json!({ "name": value.trim() }),
            "/campaign/id",
        ),
        _ => return Err(error("bad_action", "unknown campaign action")),
    };
    if value.trim().is_empty() {
        return Err(error("invalid_input", "that is empty"));
    }
    let mut inner = state.0.lock().await;
    let (Some(server), Some(token)) = (
        inner.saved.server.clone(),
        inner.saved.session_token.clone(),
    ) else {
        return Err(error("signed_out", "sign in first"));
    };
    let client = AccountClient::new(&server);
    let response = client.relay(&token, "POST", path, Some(body)).await?;
    let list = client.campaigns(&token).await?;
    inner.campaigns = list.items;
    inner.creation_refused = !list.can_create;
    let id = response
        .pointer(id_at)
        .and_then(Value::as_str)
        .map(str::to_string);
    match id {
        Some(id) => switch_to(&app, &sessions, &mut inner, &id).await?,
        None => notify_changed(&app),
    }
    Ok(status_json(
        &inner.saved,
        &inner.campaigns,
        !inner.creation_refused,
    ))
}

/// Changes the player's name (`PATCH /api/auth/me`) and updates what the app shows. The server does
/// the validation (not blank, at most 80 characters) and tells live tables the new name.
#[tauri::command]
pub async fn account_rename(
    app: AppHandle,
    state: State<'_, AccountState>,
    name: String,
) -> Result<Value, AccountError> {
    let mut inner = state.0.lock().await;
    let (Some(server), Some(token)) = (
        inner.saved.server.clone(),
        inner.saved.session_token.clone(),
    ) else {
        return Err(error("signed_out", "sign in first"));
    };
    let response = AccountClient::new(&server)
        .relay(
            &token,
            "PATCH",
            "/api/auth/me",
            Some(serde_json::json!({ "displayName": name })),
        )
        .await?;
    if let Some(new_name) = response
        .pointer("/user/displayName")
        .and_then(Value::as_str)
    {
        inner.saved.display_name = Some(new_name.to_string());
        persist(&app, &inner.saved);
    }
    notify_changed(&app);
    Ok(status_json(
        &inner.saved,
        &inner.campaigns,
        !inner.creation_refused,
    ))
}

/// What the weekly-digest switch needs: whether the server can send mail (`providers.mail`), and the account's own choice.
fn digest_view(me: &Value, providers: &Value) -> Value {
    serde_json::json!({
        "available": providers.get("mail").and_then(Value::as_bool).unwrap_or(false),
        "enabled": me.pointer("/user/emailDigest").and_then(Value::as_bool).unwrap_or(false),
    })
}

/// Reads, or with `enabled` sets, the weekly email digest (`PATCH /api/auth/me`), and says whether the server can send it.
#[tauri::command]
pub async fn account_digest(
    state: State<'_, AccountState>,
    enabled: Option<bool>,
) -> Result<Value, AccountError> {
    let (server, token) = {
        let inner = state.0.lock().await;
        match (
            inner.saved.server.clone(),
            inner.saved.session_token.clone(),
        ) {
            (Some(s), Some(t)) => (s, t),
            _ => return Err(error("signed_out", "sign in first")),
        }
    };
    let client = AccountClient::new(&server);
    let me = match enabled {
        Some(on) => {
            client
                .relay(
                    &token,
                    "PATCH",
                    "/api/auth/me",
                    Some(serde_json::json!({ "emailDigest": on })),
                )
                .await?
        }
        None => client.relay(&token, "GET", "/api/auth/me", None).await?,
    };
    let providers = client.providers().await.unwrap_or(Value::Null);
    Ok(digest_view(&me, &providers))
}

/// Sets (or, with `None`, clears) the player's own portrait: an uploaded picture's `avatar:<id>` or an
/// `emblem:<name>`. The server validates the value.
#[tauri::command]
pub async fn account_set_avatar(
    app: AppHandle,
    state: State<'_, AccountState>,
    avatar: Option<String>,
) -> Result<Value, AccountError> {
    let mut inner = state.0.lock().await;
    let (Some(server), Some(token)) = (
        inner.saved.server.clone(),
        inner.saved.session_token.clone(),
    ) else {
        return Err(error("signed_out", "sign in first"));
    };
    let response = AccountClient::new(&server)
        .relay(
            &token,
            "PATCH",
            "/api/auth/me",
            Some(serde_json::json!({ "avatarUrl": avatar })),
        )
        .await?;
    inner.saved.avatar_url = response
        .pointer("/user/avatarUrl")
        .and_then(Value::as_str)
        .map(str::to_string);
    persist(&app, &inner.saved);
    notify_changed(&app);
    Ok(status_json(
        &inner.saved,
        &inner.campaigns,
        !inner.creation_refused,
    ))
}

#[tauri::command]
pub async fn account_sign_out(
    app: AppHandle,
    state: State<'_, AccountState>,
    sessions: State<'_, SessionState>,
    // "Change server": also forget the server address, so the sign-in screen starts blank.
    forget_server: Option<bool>,
) -> Result<Value, AccountError> {
    let mut inner = state.0.lock().await;
    if let (Some(server), Some(token)) = (&inner.saved.server, &inner.saved.session_token) {
        AccountClient::new(server).logout(token).await;
    }
    let server = kept_server(&inner.saved, forget_server.unwrap_or(false));
    teardown(&app, &sessions).await;
    inner.saved = Saved {
        server,
        ..Saved::default()
    };
    inner.campaigns.clear();
    if let Some(dir) = data_dir(&app) {
        Saved::clear(&dir);
        // Keep the server address so the next sign-in only needs credentials.
        let _ = inner.saved.save(&dir);
    }
    notify_changed(&app);
    Ok(status_json(
        &inner.saved,
        &inner.campaigns,
        !inner.creation_refused,
    ))
}

/// The server address a sign-out leaves behind: kept by default, dropped by "Change server".
fn kept_server(saved: &Saved, forget: bool) -> Option<String> {
    if forget {
        None
    } else {
        saved.server.clone()
    }
}

async fn teardown(app: &AppHandle, sessions: &SessionState) {
    let voice = app
        .state::<rust_livekit::SharedClient>()
        .lock()
        .unwrap()
        .take();
    if let Some(voice) = voice {
        let _ = voice.disconnect().await;
    }
    let _ = end_session(app.clone(), sessions).await;
    crate::status_commands::reset(app);
}

/// The server revoked this session (or aged it out): forget the token, keep the server address.
pub fn on_revoked(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let state = app.state::<AccountState>();
        let mut inner = state.0.lock().await;
        inner.saved.session_token = None;
        inner.saved.campaign_id = None;
        inner.campaigns.clear();
        persist(&app, &inner.saved);
        drop(inner);
        teardown(&app, &app.state::<SessionState>()).await;
        notify_changed(&app);
    });
}

/// Fills in the table list if the app was started with the server down.
pub fn refresh_campaigns(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let state = app.state::<AccountState>();
        let mut inner = state.0.lock().await;
        if !inner.campaigns.is_empty() {
            return;
        }
        let (Some(server), Some(token)) = (
            inner.saved.server.clone(),
            inner.saved.session_token.clone(),
        ) else {
            return;
        };
        if let Ok(list) = AccountClient::new(&server).campaigns(&token).await {
            inner.creation_refused = !list.can_create;
            inner.campaigns = list.items;
            drop(inner);
            notify_changed(&app);
        }
    });
}

/// On launch: read what was saved and, if there is a session and a campaign, go live with no window
/// open. An expired token is dropped so the panel shows the sign-in form instead of a dead session.
pub fn resume(app: &AppHandle) {
    let Some(dir) = data_dir(app) else { return };
    let saved = Saved::load(&dir);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let state = app.state::<AccountState>();
        let mut inner = state.0.lock().await;
        inner.saved = saved.clone();
        let (Some(server), Some(token), Some(campaign_id)) =
            (saved.server, saved.session_token, saved.campaign_id)
        else {
            return;
        };
        let client = AccountClient::new(&server);
        match client.campaigns(&token).await {
            Ok(list) if list.items.iter().any(|c| c.id == campaign_id) => {
                inner.creation_refused = !list.can_create;
                inner.campaigns = list.items;
                let _ = go_live(
                    &app,
                    &app.state::<SessionState>(),
                    &server,
                    &token,
                    &campaign_id,
                )
                .await;
            }
            Ok(_) => {
                inner.saved.campaign_id = None;
                persist(&app, &inner.saved);
            }
            Err(err) if err.code == "unreachable" => {
                // Offline at launch: keep the session; the sync client retries on its own.
                let _ = go_live(
                    &app,
                    &app.state::<SessionState>(),
                    &server,
                    &token,
                    &campaign_id,
                )
                .await;
            }
            Err(_) => {
                inner.saved.session_token = None;
                persist(&app, &inner.saved);
            }
        }
        drop(inner);
        notify_changed(&app);
    });
}

/// The actions the server's recording endpoint accepts.
const RECORDING_ACTIONS: [&str; 4] = ["start", "pause", "resume", "stop"];

/// DM-only on the server (a player gets `forbidden`); the panel only offers it to the DM.
#[tauri::command]
pub async fn recording_control(
    state: State<'_, AccountState>,
    action: String,
) -> Result<(), AccountError> {
    if !RECORDING_ACTIONS.contains(&action.as_str()) {
        return Err(error("bad_action", "unknown recording action"));
    }
    let (server, token, campaign) = {
        let inner = state.0.lock().await;
        (
            inner.saved.server.clone(),
            inner.saved.session_token.clone(),
            inner.saved.campaign_id.clone(),
        )
    };
    let (Some(server), Some(token), Some(campaign)) = (server, token, campaign) else {
        return Err(error("signed_out", "sign in and pick a campaign first"));
    };
    AccountClient::new(&server)
        .recording_action(&token, &campaign, &action)
        .await
}

impl AccountState {
    /// The signed-in `(server, token, campaign)`, or an error asking to sign in.
    pub async fn credentials(&self) -> Result<(String, String, String), AccountError> {
        credentials(self).await
    }

    /// The server last signed in to (kept after sign-out), if any.
    pub async fn server(&self) -> Option<String> {
        self.0.lock().await.saved.server.clone()
    }

    /// This player's id, for frames that name a user.
    pub async fn user_id(&self) -> Option<String> {
        self.0.lock().await.saved.user_id.clone()
    }
}

/// Reads the signed-in `(server, token, campaign)`, or says to sign in.
async fn credentials(state: &AccountState) -> Result<(String, String, String), AccountError> {
    let inner = state.0.lock().await;
    match (
        &inner.saved.server,
        &inner.saved.session_token,
        &inner.saved.campaign_id,
    ) {
        (Some(s), Some(t), Some(c)) => Ok((s.clone(), t.clone(), c.clone())),
        _ => Err(error("signed_out", "sign in and pick a campaign first")),
    }
}

/// A panel's REST call (handouts, loot, schedule, the DM's sound library), made by Rust because the
/// webview may not reach the network. See [`crate::account::relay_path`] for what is allowed.
#[tauri::command]
pub async fn campaign_api(
    state: State<'_, AccountState>,
    method: String,
    path: String,
    body: Option<Value>,
) -> Result<Value, AccountError> {
    if !["GET", "POST", "PUT", "PATCH", "DELETE"].contains(&method.as_str()) {
        return Err(error("bad_method", "unsupported method"));
    }
    let (server, token, campaign) = credentials(&state).await?;
    let full = relay_path(&campaign, &path)?;
    AccountClient::new(&server)
        .relay(&token, &method, &full, body)
        .await
}

/// What the campaign switcher asks about a table the app is not in: its upcoming sessions (`sessions`) and the
/// person's own answer to one (`rsvp`). The paths are fixed by [`crate::account::table_call`].
#[tauri::command]
pub async fn table_api(
    state: State<'_, AccountState>,
    action: String,
    campaign_id: String,
    session_id: Option<String>,
    status: Option<String>,
) -> Result<Value, AccountError> {
    let (method, path, body) = crate::account::table_call(
        &action,
        &campaign_id,
        session_id.as_deref(),
        status.as_deref(),
    )?;
    let (server, token) = {
        let inner = state.0.lock().await;
        match (&inner.saved.server, &inner.saved.session_token) {
            (Some(s), Some(t)) => (s.clone(), t.clone()),
            _ => return Err(error("signed_out", "sign in first")),
        }
    };
    AccountClient::new(&server)
        .relay(&token, method, &path, body)
        .await
}

/// Asking to join a campaign, and the DM's side of it. Works with no campaign chosen (the list of open
/// tables is for someone who is in none); the paths are fixed by [`crate::account::join_call`].
#[tauri::command]
pub async fn join_api(
    state: State<'_, AccountState>,
    action: String,
    campaign_id: Option<String>,
    request_id: Option<String>,
    message: Option<String>,
    flag: Option<bool>,
) -> Result<Value, AccountError> {
    let (method, path, body) = crate::account::join_call(
        &action,
        campaign_id.as_deref(),
        request_id.as_deref(),
        message.as_deref(),
        flag,
    )?;
    let (server, token) = {
        let inner = state.0.lock().await;
        match (&inner.saved.server, &inner.saved.session_token) {
            (Some(s), Some(t)) => (s.clone(), t.clone()),
            _ => return Err(error("signed_out", "sign in first")),
        }
    };
    AccountClient::new(&server)
        .relay(&token, method, &path, body)
        .await
}

/// Searches the campaign's recorded history (transcripts and the summaries the caller may see).
#[tauri::command]
pub async fn records_search(
    state: State<'_, AccountState>,
    query: String,
) -> Result<Value, AccountError> {
    let (server, token, campaign) = credentials(&state).await?;
    let path = crate::account::records_search_path(&campaign, &query)?;
    AccountClient::new(&server)
        .relay(&token, "GET", &path, None)
        .await
}

/// Recall (0.8.0): the DM's search over the campaign's memory. The server refuses anyone but the DM.
#[tauri::command]
pub async fn recall_search(
    state: State<'_, AccountState>,
    query: String,
    sessions: Option<String>,
) -> Result<Value, AccountError> {
    let (server, token, campaign) = credentials(&state).await?;
    let path = crate::account::recall_search_path(
        &campaign,
        &query,
        sessions.as_deref().unwrap_or("all"),
    )?;
    AccountClient::new(&server)
        .relay(&token, "GET", &path, None)
        .await
}

/// A Recall result in its surroundings (marks nothing).
#[tauri::command]
pub async fn recall_passage(
    state: State<'_, AccountState>,
    passage_id: String,
) -> Result<Value, AccountError> {
    let (server, token, campaign) = credentials(&state).await?;
    let path = crate::account::recall_passage_path(&campaign, &passage_id)?;
    AccountClient::new(&server)
        .relay(&token, "GET", &path, None)
        .await
}

/// The DM opened a Recall result: the next session's processing folds it into memory.
#[tauri::command]
pub async fn recall_mark(
    state: State<'_, AccountState>,
    passage_id: Option<String>,
    entry_id: Option<String>,
) -> Result<Value, AccountError> {
    let (server, token, campaign) = credentials(&state).await?;
    let body = match (passage_id, entry_id) {
        (Some(p), None) => serde_json::json!({ "passageId": p }),
        (None, Some(e)) => serde_json::json!({ "entryId": e }),
        _ => return Err(error("invalid_input", "mark one result")),
    };
    // Checked like the passage path: a plain id only.
    let check = body
        .as_object()
        .and_then(|o| o.values().next())
        .and_then(Value::as_str)
        .unwrap_or("");
    crate::account::recall_passage_path(&campaign, check)?;
    let path = format!("/api/campaigns/{campaign}/recall/marks");
    AccountClient::new(&server)
        .relay(&token, "POST", &path, Some(body))
        .await
}

/// The characters whose portraits the reader may open: all of them for the DM, their own for a player.
#[tauri::command]
pub async fn portrait_characters(state: State<'_, AccountState>) -> Result<Value, AccountError> {
    let (server, token, campaign) = credentials(&state).await?;
    let path = format!("/api/campaigns/{campaign}/portraits");
    AccountClient::new(&server)
        .relay(&token, "GET", &path, None)
        .await
}

/// One portrait call; the server decides who may make it. `tail` is appended to a checked path.
async fn portrait_call(
    state: &State<'_, AccountState>,
    method: &str,
    character_id: &str,
    line_id: Option<&str>,
    tail: &str,
    body: Option<Value>,
) -> Result<Value, AccountError> {
    let (server, token, campaign) = credentials(state).await?;
    let path = crate::account::portrait_path(&campaign, character_id, line_id)?;
    AccountClient::new(&server)
        .relay(&token, method, &format!("{path}{tail}"), body)
        .await
}

#[tauri::command]
pub async fn portrait_get(
    state: State<'_, AccountState>,
    character_id: String,
) -> Result<Value, AccountError> {
    portrait_call(&state, "GET", &character_id, None, "", None).await
}

#[tauri::command]
pub async fn portrait_line_add(
    state: State<'_, AccountState>,
    character_id: String,
    text: String,
) -> Result<Value, AccountError> {
    let body = serde_json::json!({ "text": text });
    portrait_call(&state, "POST", &character_id, None, "/lines", Some(body)).await
}

#[tauri::command]
pub async fn portrait_line_edit(
    state: State<'_, AccountState>,
    character_id: String,
    line_id: String,
    text: String,
) -> Result<Value, AccountError> {
    let body = serde_json::json!({ "text": text });
    portrait_call(
        &state,
        "PATCH",
        &character_id,
        Some(&line_id),
        "",
        Some(body),
    )
    .await
}

/// Lets the bard use a line read from the sheet.
#[tauri::command]
pub async fn portrait_line_accept(
    state: State<'_, AccountState>,
    character_id: String,
    line_id: String,
) -> Result<Value, AccountError> {
    portrait_call(
        &state,
        "POST",
        &character_id,
        Some(&line_id),
        "/accept",
        None,
    )
    .await
}

#[tauri::command]
pub async fn portrait_line_remove(
    state: State<'_, AccountState>,
    character_id: String,
    line_id: String,
) -> Result<Value, AccountError> {
    portrait_call(&state, "DELETE", &character_id, Some(&line_id), "", None).await
}

/// D&D Beyond sync for one of the player's characters: `status`, `link` (with a sheet address),
/// `sync` or `unlink`. The server does the work; this only keeps the paths fixed.
#[tauri::command]
pub async fn ddb_api(
    state: State<'_, AccountState>,
    action: String,
    character_id: Option<String>,
    url: Option<String>,
) -> Result<Value, AccountError> {
    let (server, token, campaign) = if action == "status" {
        let (s, t, _) = credentials(&state)
            .await
            .map_err(|_| error("signed_out", "sign in first"))?;
        (s, t, String::new())
    } else {
        credentials(&state).await?
    };
    let (method, path, body) =
        crate::account::ddb_call(&action, &campaign, character_id.as_deref(), url.as_deref())?;
    AccountClient::new(&server)
        .relay(&token, method, path, body)
        .await
}

/// Uploads a sound clip to the DM's own library: a new sound (`sound_id` empty) or one more take of an existing
/// one. `data` is the file, base64; the server checks it really is audio and how big it may be.
#[tauri::command]
pub async fn sound_upload(
    state: State<'_, AccountState>,
    sound_id: Option<String>,
    name: String,
    category: String,
    filename: String,
    data: String,
) -> Result<Value, AccountError> {
    use base64::Engine;
    let (server, token, _campaign) = credentials(&state).await?;
    let path = crate::account::sound_upload_path(sound_id.as_deref(), &name, &category, &filename)?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(|_| error("invalid_input", "that sound could not be read"))?;
    if bytes.is_empty() || bytes.len() > crate::account::MAX_SOUND_UPLOAD_BYTES {
        return Err(error(
            "invalid_input",
            "the sound is empty or too large (5 MB at most)",
        ));
    }
    AccountClient::new(&server)
        .upload(&token, &path, bytes)
        .await
}

/// Uploads a picture (a pasted screenshot, a map) as a new handout. `data` is the file, base64;
/// the server checks what it really is and how big it may be.
#[tauri::command]
pub async fn handout_upload(
    state: State<'_, AccountState>,
    title: String,
    kind: String,
    name: String,
    data: String,
) -> Result<Value, AccountError> {
    use base64::Engine;
    let (server, token, campaign) = credentials(&state).await?;
    let path = crate::account::handout_upload_path(&campaign, &title, &kind, &name)?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(|_| error("invalid_input", "that picture could not be read"))?;
    if bytes.is_empty() || bytes.len() > crate::account::MAX_UPLOAD_BYTES {
        return Err(error(
            "invalid_input",
            "the picture is empty or too large (12 MB at most)",
        ));
    }
    AccountClient::new(&server)
        .upload(&token, &path, bytes)
        .await
}

/// Attaches a picture or PDF to the DM's notes. `data` is the file, base64; the server checks what it really
/// is and how big it may be (the operator's ceiling).
#[tauri::command]
pub async fn gm_note_upload(
    state: State<'_, AccountState>,
    name: String,
    data: String,
) -> Result<Value, AccountError> {
    use base64::Engine;
    let (server, token, campaign) = credentials(&state).await?;
    let path = crate::account::gm_note_upload_path(&campaign, &name)?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(|_| error("invalid_input", "that file could not be read"))?;
    if bytes.is_empty() || bytes.len() > crate::account::MAX_GM_UPLOAD_BYTES {
        return Err(error("invalid_input", "the file is empty or too large"));
    }
    AccountClient::new(&server)
        .upload(&token, &path, bytes)
        .await
}

/// Adds a file to Lore Import's sources. `data` is the file, base64; the server checks what it is and how big.
#[tauri::command]
pub async fn lore_upload(
    state: State<'_, AccountState>,
    name: String,
    data: String,
) -> Result<Value, AccountError> {
    use base64::Engine;
    let (server, token, campaign) = credentials(&state).await?;
    let path = crate::account::lore_upload_path(&campaign, &name)?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(|_| error("invalid_input", "that file could not be read"))?;
    if bytes.is_empty() || bytes.len() > crate::account::MAX_GM_UPLOAD_BYTES {
        return Err(error("invalid_input", "the file is empty or too large"));
    }
    AccountClient::new(&server)
        .upload(&token, &path, bytes)
        .await
}

/// Uploads a file Rust made itself (a narration) to Lore Import, only while `campaign_id` is still the open campaign.
pub(crate) async fn lore_upload_bytes(
    state: &State<'_, AccountState>,
    campaign_id: &str,
    name: &str,
    bytes: Vec<u8>,
) -> Result<(), String> {
    let said = |e: AccountError| e.message;
    let (server, token, campaign) = credentials(state).await.map_err(said)?;
    if campaign != campaign_id {
        return Err("you have switched campaigns since you recorded that".into());
    }
    let path = crate::account::lore_upload_path(&campaign, name).map_err(said)?;
    AccountClient::new(&server)
        .upload(&token, &path, bytes)
        .await
        .map_err(said)?;
    Ok(())
}

/// Opens a link from the DM's notes in the system's default browser, never inside the app. Only `http`
/// and `https` addresses are accepted (no `file:`, no custom schemes).
#[tauri::command]
pub async fn open_external_link(app: AppHandle, url: String) -> Result<(), AccountError> {
    use tauri_plugin_opener::OpenerExt;
    let url = external_link(&url)?;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|_| error("open_failed", "could not open your browser"))
}

/// A web address safe to hand to the system: `http` or `https` with a host, and nothing longer than 2,000 characters.
fn external_link(raw: &str) -> Result<String, AccountError> {
    let bad = || error("invalid_input", "only web links can be opened");
    if raw.len() > 2000 {
        return Err(bad());
    }
    let parsed = url::Url::parse(raw.trim()).map_err(|_| bad())?;
    if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
        return Err(bad());
    }
    Ok(parsed.to_string())
}

/// Adds a picture to a picture handout (`data` is the file, base64; the server checks it).
#[tauri::command]
pub async fn handout_add_image(
    state: State<'_, AccountState>,
    handout_id: String,
    name: String,
    data: String,
) -> Result<Value, AccountError> {
    use base64::Engine;
    let (server, token, campaign) = credentials(&state).await?;
    let path = crate::account::handout_image_path(&campaign, &handout_id, &name)?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(|_| error("invalid_input", "that picture could not be read"))?;
    if bytes.is_empty() || bytes.len() > crate::account::MAX_UPLOAD_BYTES {
        return Err(error(
            "invalid_input",
            "the picture is empty or too large (12 MB at most)",
        ));
    }
    AccountClient::new(&server)
        .upload(&token, &path, bytes)
        .await
}

/// A file the server holds, as a `data:` URL the panel can show (its CSP allows `data:` images only).
#[tauri::command]
pub async fn campaign_file(
    state: State<'_, AccountState>,
    path: String,
) -> Result<String, AccountError> {
    use base64::Engine;
    let (server, token, campaign) = credentials(&state).await?;
    let full = relay_path(&campaign, &path)?;
    let (mime, bytes) = AccountClient::new(&server)
        .fetch_file(&token, &full)
        .await?;
    // Pictures show directly; a PDF is read by the handout viewer's own page renderer.
    if !mime.starts_with("image/") && mime != "application/pdf" {
        return Err(error("not_an_image", "that file is not a picture or a PDF"));
    }
    Ok(format!(
        "data:{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}

/// An avatar id is a UUID; anything else never reaches the server as a path.
fn is_avatar_id(id: &str) -> bool {
    id.len() == 36 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

/// The server and session token, for calls that are not about a campaign.
async fn server_credentials(state: &AccountState) -> Result<(String, String), AccountError> {
    let inner = state.0.lock().await;
    match (&inner.saved.server, &inner.saved.session_token) {
        (Some(s), Some(t)) => Ok((s.clone(), t.clone())),
        _ => Err(error("signed_out", "sign in first")),
    }
}

/// Uploads a portrait (already shrunk by the panel; base64) and returns `{ id }`. The server checks
/// it really is a small picture.
#[tauri::command]
pub async fn avatar_upload(
    state: State<'_, AccountState>,
    data: String,
) -> Result<Value, AccountError> {
    use base64::Engine;
    let (server, token) = server_credentials(&state).await?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(|_| error("invalid_input", "that picture could not be read"))?;
    if bytes.is_empty() || bytes.len() > 256 * 1024 {
        return Err(error("invalid_input", "the picture is empty or too large"));
    }
    AccountClient::new(&server)
        .upload(&token, "/api/avatars/upload", bytes)
        .await
}

/// A portrait as a `data:` URL, because the webview may not fetch from the network (its CSP allows
/// images from `data:` only).
#[tauri::command]
pub async fn avatar_image(
    state: State<'_, AccountState>,
    id: String,
) -> Result<String, AccountError> {
    use base64::Engine;
    if !is_avatar_id(&id) {
        return Err(error("bad_path", "that is not a picture id"));
    }
    let (server, token) = server_credentials(&state).await?;
    let (mime, bytes) = AccountClient::new(&server)
        .fetch_file(&token, &format!("/api/avatars/{id}"))
        .await?;
    if !mime.starts_with("image/") {
        return Err(error("not_an_image", "that is not a picture"));
    }
    Ok(format!(
        "data:{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}

#[cfg(test)]
#[path = "../test/account_commands/avatar_tests.rs"]
mod avatar_tests;

#[cfg(test)]
#[path = "../test/account_commands/switch_tests.rs"]
mod switch_tests;

#[cfg(test)]
#[path = "../test/account_commands/dev_tests.rs"]
mod dev_tests;

#[cfg(test)]
#[path = "../test/account_commands/connect_page_tests.rs"]
mod connect_page_tests;

#[cfg(test)]
#[path = "../test/account_commands/home_tests.rs"]
mod home_tests;

#[cfg(test)]
#[path = "../test/account_commands/external_link_tests.rs"]
mod external_link_tests;

#[cfg(test)]
#[path = "../test/account_commands/sign_out_tests.rs"]
mod sign_out_tests;

#[cfg(test)]
#[path = "../test/account_commands/digest_tests.rs"]
mod digest_tests;
