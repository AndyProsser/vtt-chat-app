#[test]
fn records_search_encodes_the_text_and_checks_its_length() {
    use super::records_search_path;
    assert_eq!(
        records_search_path("c1", " red dragon&x ").unwrap(),
        "/api/campaigns/c1/recordings/search?q=red%20dragon%26x&limit=20"
    );
    assert!(records_search_path("c1", "a").is_err());
    assert!(records_search_path("c/1", "dragon").is_err());
    assert!(super::relay_path("c1", "recordings/abc/transcript").is_ok());
}

#[test]
fn table_calls_are_fixed_paths_with_checked_ids() {
    use super::table_call;
    let (m, p, b) = table_call("sessions", "c1", None, None).unwrap();
    assert_eq!(
        (m, p.as_str(), b),
        ("GET", "/api/campaigns/c1/sessions", None)
    );
    let (m, p, b) = table_call("rsvp", "c1", Some("s-2"), Some("late")).unwrap();
    assert_eq!(m, "PUT");
    assert_eq!(p, "/api/campaigns/c1/sessions/s-2/rsvp");
    assert_eq!(b, Some(serde_json::json!({ "status": "late" })));
    // Anything that is not a plain id, a known status or a known action is refused.
    assert!(table_call("sessions", "../x", None, None).is_err());
    assert!(table_call("sessions", "a/b", None, None).is_err());
    assert!(table_call("sessions", "", None, None).is_err());
    assert!(table_call("rsvp", "c1", None, Some("yes")).is_err());
    assert!(table_call("rsvp", "c1", Some("s?x=1"), Some("yes")).is_err());
    assert!(table_call("rsvp", "c1", Some("s1"), Some("maybe")).is_err());
    assert!(table_call("delete", "c1", Some("s1"), None).is_err());
}

#[test]
fn join_calls_are_fixed_paths_with_checked_ids() {
    use super::join_call;
    assert_eq!(
        join_call("open", None, None, None, None).unwrap().1,
        "/api/campaigns/open"
    );
    let (m, p, b) = join_call("request", Some("c1"), None, Some("  hi  "), None).unwrap();
    assert_eq!((m, p.as_str()), ("POST", "/api/campaigns/c1/join-requests"));
    assert_eq!(b.unwrap()["message"], "hi");
    let (_, _, b) = join_call("request", Some("c1"), None, Some("  "), None).unwrap();
    assert_eq!(b.unwrap(), serde_json::json!({}));
    let long = "x".repeat(281);
    assert!(join_call("request", Some("c1"), None, Some(&long), None).is_err());
    let (m, p, _) = join_call("withdraw", Some("c1"), None, None, None).unwrap();
    assert_eq!(
        (m, p.as_str()),
        ("DELETE", "/api/campaigns/c1/join-requests/mine")
    );
    let (m, p, b) = join_call("decide", Some("c1"), Some("r-2"), None, Some(true)).unwrap();
    assert_eq!(
        (m, p.as_str()),
        ("POST", "/api/campaigns/c1/join-requests/r-2/decision")
    );
    assert_eq!(b.unwrap()["approve"], true);
    let (m, p, b) = join_call("allow", Some("c1"), None, None, Some(false)).unwrap();
    assert_eq!((m, p.as_str()), ("PATCH", "/api/campaigns/c1"));
    assert_eq!(b.unwrap()["allowJoin"], false);
    assert!(join_call("list", Some("../x"), None, None, None).is_err());
    assert!(join_call("decide", Some("c1"), Some("a/b"), None, Some(true)).is_err());
    assert!(join_call("decide", Some("c1"), Some("r"), None, None).is_err());
    assert!(join_call("delete", Some("c1"), None, None, None).is_err());
}

#[test]
fn ddb_calls_are_fixed_paths_with_checked_ids() {
    use super::ddb_call;
    let (m, p, b) = ddb_call("link", "c1", Some("ch-2"), Some("https://x/characters/1")).unwrap();
    assert_eq!((m, p), ("POST", "/api/ddb/link"));
    assert_eq!(b.unwrap()["url"], "https://x/characters/1");
    assert_eq!(
        ddb_call("status", "", None, None).unwrap().1,
        "/api/ddb/status"
    );
    assert!(ddb_call("sync", "c1", Some("../x"), None).is_err());
    assert!(ddb_call("link", "c1", Some("ch"), None).is_err());
    assert!(ddb_call("delete", "c1", Some("ch"), None).is_err());
}

use super::*;

#[test]
fn server_addresses_are_normalised() {
    assert_eq!(
        normalise_server(" play.example.com/ ").unwrap(),
        "https://play.example.com"
    );
    assert_eq!(
        normalise_server("http://192.168.1.5:3000").unwrap(),
        "http://192.168.1.5:3000"
    );
    assert!(normalise_server("").is_err());
    assert!(normalise_server("ftp://x").is_err());
    assert!(normalise_server("https://").is_err());
    // Not a host:port at all (a link must not smuggle in anything else).
    for bad in [
        "javascript:alert(1)",
        "a b",
        "user@host",
        "ho!st",
        "http://:80",
        "x:notaport",
    ] {
        assert!(normalise_server(bad).is_err(), "{bad}");
    }
    assert_eq!(
        normalise_server("[::1]:3000").unwrap(),
        "https://[::1]:3000"
    );
}

use std::cell::RefCell;

/// A keychain stand-in; `broken` models a machine with no Secret Service.
#[derive(Default)]
struct MemStore {
    secret: RefCell<Option<String>>,
    broken: bool,
}
impl SecretStore for MemStore {
    fn get(&self) -> Option<String> {
        self.secret.borrow().clone().filter(|_| !self.broken)
    }
    fn set(&self, s: &str) -> Result<(), String> {
        if self.broken {
            return Err("no secret service".into());
        }
        *self.secret.borrow_mut() = Some(s.into());
        Ok(())
    }
    fn delete(&self) {
        *self.secret.borrow_mut() = None;
    }
}

fn sample() -> Saved {
    Saved {
        server: Some("https://h".into()),
        session_token: Some("tok".into()),
        campaign_id: Some("c1".into()),
        user_id: Some("u1".into()),
        display_name: Some("Ann".into()),
        avatar_url: None,
    }
}

#[test]
fn the_token_lives_in_the_keychain_not_the_file() {
    let dir = tempfile::tempdir().unwrap();
    let store = MemStore::default();
    assert_eq!(Saved::load_with(dir.path(), &store), Saved::default());
    sample().save_with(dir.path(), &store).unwrap();
    let file = std::fs::read_to_string(dir.path().join("account.json")).unwrap();
    assert!(!file.contains("tok"), "token must not be on disk: {file}");
    assert_eq!(Saved::load_with(dir.path(), &store), sample());
    Saved::clear_with(dir.path(), &store);
    assert_eq!(Saved::load_with(dir.path(), &store), Saved::default());
    assert!(store.get().is_none());
}

#[test]
fn signing_out_removes_the_token_from_the_keychain() {
    let dir = tempfile::tempdir().unwrap();
    let store = MemStore::default();
    sample().save_with(dir.path(), &store).unwrap();
    let signed_out = Saved {
        session_token: None,
        ..sample()
    };
    signed_out.save_with(dir.path(), &store).unwrap();
    assert!(store.get().is_none());
}

#[test]
fn an_old_file_token_moves_into_the_keychain() {
    let dir = tempfile::tempdir().unwrap();
    let none = MemStore {
        broken: true,
        ..MemStore::default()
    };
    sample().save_with(dir.path(), &none).unwrap(); // no keychain: stays in the file
    let store = MemStore::default();
    assert_eq!(Saved::load_with(dir.path(), &store), sample());
    assert_eq!(store.get().as_deref(), Some("tok"));
    let file = std::fs::read_to_string(dir.path().join("account.json")).unwrap();
    assert!(!file.contains("tok"));
}

#[test]
fn without_a_keychain_the_private_file_still_resumes() {
    let dir = tempfile::tempdir().unwrap();
    let store = MemStore {
        broken: true,
        ..MemStore::default()
    };
    sample().save_with(dir.path(), &store).unwrap();
    assert_eq!(Saved::load_with(dir.path(), &store), sample());
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(dir.path().join("account.json"))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o077, 0, "fallback file must be owner-only");
    }
}

#[test]
fn an_added_picture_goes_to_its_own_handout_and_nothing_else() {
    assert_eq!(
        handout_image_path("c1", "h-1", "second map.png").unwrap(),
        "/api/campaigns/c1/handouts/h-1/images?name=second+map.png"
    );
    assert!(handout_image_path("c1", "../x", "n").is_err());
    assert!(handout_image_path("c1", "", "n").is_err());
    assert!(handout_image_path("c 1", "h", "n").is_err());
}

#[test]
fn a_handout_upload_path_encodes_its_values_and_refuses_the_wrong_things() {
    assert_eq!(
        handout_upload_path("c1", " Map of the crypt & more ", "map", "crypt map.png").unwrap(),
        "/api/campaigns/c1/handouts/upload?title=Map+of+the+crypt+%26+more&kind=map&name=crypt+map.png"
    );
    assert!(handout_upload_path("c1", "x", "video", "n").is_err());
    assert!(handout_upload_path("c1", "   ", "image", "n").is_err());
    assert!(handout_upload_path("c1/../x", "x", "image", "n").is_err());
    assert!(handout_upload_path("", "x", "image", "n").is_err());
    let long = "t".repeat(201);
    assert!(handout_upload_path("c1", &long, "image", "n").is_err());
}

#[test]
fn a_gm_note_upload_path_encodes_the_name_and_refuses_a_bad_campaign() {
    assert_eq!(
        gm_note_upload_path("c1", "Map of the keep & more.png").unwrap(),
        "/api/campaigns/c1/gm/notes/files?name=Map+of+the+keep+%26+more.png"
    );
    assert!(gm_note_upload_path("c1/../x", "n").is_err());
    assert!(gm_note_upload_path("", "n").is_err());
    assert_eq!(
        relay_path("c1", "gm/notes").unwrap(),
        "/api/campaigns/c1/gm/notes"
    );
    assert_eq!(
        relay_path("c1", "gm/notes/files/f-1").unwrap(),
        "/api/campaigns/c1/gm/notes/files/f-1"
    );
}

#[test]
fn a_sound_upload_path_encodes_its_values_and_refuses_the_wrong_things() {
    assert_eq!(
        sound_upload_path(None, " Door & hinge ", "effect", "door 1.ogg").unwrap(),
        "/api/soundboard/sounds/upload?name=Door+%26+hinge&category=effect&filename=door+1.ogg"
    );
    assert_eq!(
        sound_upload_path(Some("s-1"), "", "", "take 2.wav").unwrap(),
        "/api/soundboard/sounds/s-1/takes?filename=take+2.wav"
    );
    assert!(sound_upload_path(None, "x", "podcast", "f").is_err());
    assert!(sound_upload_path(None, "   ", "music", "f").is_err());
    assert!(sound_upload_path(None, &"n".repeat(121), "music", "f").is_err());
    assert!(sound_upload_path(Some("../x"), "x", "effect", "f").is_err());
    assert!(sound_upload_path(Some(""), "x", "effect", "f").is_err());
}

#[test]
fn the_relay_only_reaches_allowed_areas() {
    assert_eq!(
        relay_path("c1", "handouts/h-1/show").unwrap(),
        "/api/campaigns/c1/handouts/h-1/show"
    );
    assert_eq!(
        relay_path("c1", "soundboard/library").unwrap(),
        "/api/soundboard/library"
    );
    assert_eq!(
        relay_path("c1", "characters/ch-1").unwrap(),
        "/api/campaigns/c1/characters/ch-1"
    );
    // The DM's campaign tools: who is here, invite codes, handing over the DM role, leaving.
    for area in [
        "members",
        "invites",
        "dm-swap",
        "leave",
        "characters",
        "active-character",
    ] {
        assert_eq!(
            relay_path("c1", area).unwrap(),
            format!("/api/campaigns/c1/{area}")
        );
    }
    // The campaign itself, for the DM's rename, description and Public/Private.
    assert_eq!(
        relay_path("c1", "chat?limit=50&before=1700000000001").unwrap(),
        "/api/campaigns/c1/chat?limit=50&before=1700000000001"
    );
    for bad in [
        "chat?limit=50",
        "chat?limit=50&before=1;x",
        "chat?limit=50&before=1&x=2",
        "chat?limit=a&before=1",
        "handouts?limit=50&before=1",
        "chat/../x?limit=1&before=1",
    ] {
        assert!(relay_path("c1", bad).is_err(), "{bad}");
    }
    assert_eq!(relay_path("c1", "").unwrap(), "/api/campaigns/c1");
    assert!(relay_path("c1/../x", "").is_err());
    for bad in [
        "auth/logout",
        "handouts/../auth/logout",
        "handouts//x",
        "handouts?x=1",
        "/handouts",
        "https://evil.example/handouts",
        "campaigns/c2/loot",
        "recording",
    ] {
        assert!(relay_path("c1", bad).is_err(), "{bad:?} must be refused");
    }
    assert!(relay_path("c1/../x", "loot").is_err());
}

/// Serves one canned response and returns `(base url, the raw request it received)`.
async fn one_shot_server(
    status: &str,
    content_type: &str,
    body: Vec<u8>,
) -> (String, tokio::task::JoinHandle<String>) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let task = tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let mut received = Vec::new();
        let mut buf = [0u8; 4096];
        loop {
            let n = socket.read(&mut buf).await.unwrap();
            received.extend_from_slice(&buf[..n]);
            let text = String::from_utf8_lossy(&received).to_string();
            if let Some(split) = text.find("\r\n\r\n") {
                let length = text
                    .lines()
                    .find_map(|l| {
                        l.to_ascii_lowercase()
                            .strip_prefix("content-length: ")
                            .map(|v| v.trim().parse::<usize>().unwrap())
                    })
                    .unwrap_or(0);
                if received.len() >= split + 4 + length {
                    break;
                }
            }
            if n == 0 {
                break;
            }
        }
        socket.write_all(head.as_bytes()).await.unwrap();
        socket.write_all(&body).await.unwrap();
        String::from_utf8_lossy(&received).to_string()
    });
    (base, task)
}

#[test]
fn link_codes_are_normalised_and_validated() {
    assert_eq!(normalise_link_code("abcd-2345"), Some("ABCD2345".into()));
    assert_eq!(normalise_link_code(" ab cd 2345 "), Some("ABCD2345".into()));
    assert_eq!(
        normalise_link_code("ABCD-234I"),
        None,
        "I is not in the alphabet"
    );
    assert_eq!(normalise_link_code("ABCD-234"), None);
    assert_eq!(normalise_link_code("ABCD-23456"), None);
    assert_eq!(normalise_link_code(""), None);
}

// Fixtures below copy the exact shapes the backend sends (backend/src/lib/auth/deviceFlow.ts,
// backend/src/lib/http/authRoutes.ts and `publicUser` in middleware.ts): `expiresAt` is epoch
// milliseconds (a JSON number), `user` carries every public field, `avatarUrl` may be null.
const REAL_DEVICE_START: &[u8] = br#"{"requestId":"5f0c8a52-3f0e-4b7e-9d6a-0c1f2e3d4b5a","userCode":"ABCD-2345","pollSecret":"poll-secret-test-fixture-not-a-real-secret","expiresAt":1762820100000}"#;
const REAL_SIGNED_IN: &[u8] = br#"{"user":{"id":"8d2b1c3e-0a4f-4e6b-9c7d-1e2f3a4b5c6d","email":"ann@example.com","displayName":"Ann","avatarUrl":null,"isAdmin":false,"consentVersion":"1"},"sessionToken":"T","needsConsent":false}"#;

#[tokio::test]
async fn device_start_posts_the_label_and_parses_the_reply() {
    let (base, request) = one_shot_server(
        "201 Created",
        "application/json",
        REAL_DEVICE_START.to_vec(),
    )
    .await;
    let start = AccountClient::new(&base).device_start().await.unwrap();
    assert_eq!(start.request_id, "5f0c8a52-3f0e-4b7e-9d6a-0c1f2e3d4b5a");
    assert_eq!(start.user_code, "ABCD-2345");
    assert_eq!(
        start.poll_secret,
        "poll-secret-test-fixture-not-a-real-secret"
    );
    assert_eq!(start.expires_at, 1_762_820_100_000);
    assert_eq!(start.approve_url, format!("{base}/connect?c=ABCD-2345"));
    // The panel reads `expiresAt` as a number too (panels-ui DeviceStart type).
    let json = serde_json::to_value(&start).unwrap();
    assert_eq!(json["expiresAt"], serde_json::json!(1_762_820_100_000_i64));
    let request = request.await.unwrap();
    assert!(request.starts_with("POST /api/auth/device "), "{request}");
    assert!(request.contains("deviceLabel"));
}

#[tokio::test]
async fn a_server_without_device_sign_in_is_reported_as_too_old() {
    // What a 0.3 server's Express answers for an unknown route.
    let (base, _r) = one_shot_server(
        "404 Not Found",
        "text/html; charset=utf-8",
        b"<!DOCTYPE html><pre>Cannot POST /api/auth/device</pre>".to_vec(),
    )
    .await;
    let err = AccountClient::new(&base).device_start().await.unwrap_err();
    assert_eq!(err.code, "server_too_old");
    assert_eq!(
        err.message,
        "this server is older than the app — ask the person who runs it to update the server"
    );
}

#[tokio::test]
async fn device_poll_is_none_while_pending_and_expired_on_404() {
    let (base, request) = one_shot_server(
        "202 Accepted",
        "application/json",
        br#"{"pending":true}"#.to_vec(),
    )
    .await;
    let out = AccountClient::new(&base).device_poll("r1", "sec").await;
    assert_eq!(out.unwrap(), None);
    let request = request.await.unwrap();
    assert!(
        request.starts_with("POST /api/auth/device/poll "),
        "{request}"
    );
    assert!(request.contains(r#""requestId":"r1""#) && request.contains(r#""pollSecret":"sec""#));

    let (base, _r) = one_shot_server(
        "404 Not Found",
        "application/json",
        br#"{"error":"invalid_token"}"#.to_vec(),
    )
    .await;
    let err = AccountClient::new(&base)
        .device_poll("r1", "sec")
        .await
        .unwrap_err();
    assert_eq!(err.code, "expired");
}

#[tokio::test]
async fn device_poll_returns_the_login_when_approved() {
    let (base, _r) = one_shot_server("200 OK", "application/json", REAL_SIGNED_IN.to_vec()).await;
    let out = AccountClient::new(&base)
        .device_poll("r1", "sec")
        .await
        .unwrap()
        .unwrap();
    assert_eq!(out.session_token, "T");
    assert_eq!(out.user_id, "8d2b1c3e-0a4f-4e6b-9c7d-1e2f3a4b5c6d");
    assert_eq!(out.display_name, "Ann");
    assert_eq!(out.avatar_url, None);
}

#[tokio::test]
async fn a_poll_for_an_account_with_a_stale_notice_is_consent_required() {
    let reply = String::from_utf8(REAL_SIGNED_IN.to_vec())
        .unwrap()
        .replace(r#""needsConsent":false"#, r#""needsConsent":true"#);
    let (base, _r) = one_shot_server("200 OK", "application/json", reply.into_bytes()).await;
    let err = AccountClient::new(&base)
        .device_poll("r1", "sec")
        .await
        .unwrap_err();
    assert_eq!(err.code, "consent_required");
    assert!(
        err.message.contains("sign in on the web page to accept it"),
        "{}",
        err.message
    );
}

#[tokio::test]
async fn a_code_redeem_parses_the_real_reply() {
    let (base, request) =
        one_shot_server("200 OK", "application/json", REAL_SIGNED_IN.to_vec()).await;
    let out = AccountClient::new(&base)
        .redeem_code("ABCD2345")
        .await
        .unwrap();
    assert_eq!(out.user_id, "8d2b1c3e-0a4f-4e6b-9c7d-1e2f3a4b5c6d");
    let request = request.await.unwrap();
    assert!(request.starts_with("POST /api/auth/magic-link/redeem "));
    assert!(request.contains(r#""token":"ABCD2345""#));
}

#[tokio::test]
async fn recording_actions_post_the_action_with_the_bearer_token() {
    let (base, request) = one_shot_server(
        "200 OK",
        "application/json",
        br#"{"recordingId":"r"}"#.to_vec(),
    )
    .await;
    AccountClient::new(&base)
        .recording_action("TOK", "c1", "pause")
        .await
        .unwrap();
    let request = request.await.unwrap();
    assert!(
        request.starts_with("POST /api/campaigns/c1/recording "),
        "{request}"
    );
    assert!(request.to_lowercase().contains("authorization: bearer tok"));
    assert!(request.contains(r#"{"action":"pause"}"#));
}

#[tokio::test]
async fn the_relay_forwards_method_path_and_body_and_surfaces_server_errors() {
    let (base, request) =
        one_shot_server("200 OK", "application/json", br#"{"loot":[]}"#.to_vec()).await;
    let out = AccountClient::new(&base)
        .relay(
            "TOK",
            "POST",
            "/api/campaigns/c1/loot",
            Some(json!({"name":"Gem"})),
        )
        .await
        .unwrap();
    assert_eq!(out["loot"], json!([]));
    let request = request.await.unwrap();
    assert!(
        request.starts_with("POST /api/campaigns/c1/loot "),
        "{request}"
    );
    assert!(request.contains(r#"{"name":"Gem"}"#));

    let (base, _) = one_shot_server(
        "403 Forbidden",
        "application/json",
        br#"{"error":"forbidden","message":"only the DM"}"#.to_vec(),
    )
    .await;
    let err = AccountClient::new(&base)
        .relay("TOK", "DELETE", "/api/campaigns/c1/loot/x", None)
        .await
        .unwrap_err();
    assert_eq!(
        (err.code.as_str(), err.message.as_str()),
        ("forbidden", "only the DM")
    );
}

#[tokio::test]
async fn fetch_file_returns_mime_and_bytes_and_a_204_relay_is_null() {
    let (base, _) = one_shot_server("200 OK", "image/png", vec![1, 2, 3]).await;
    let (mime, bytes) = AccountClient::new(&base)
        .fetch_file("TOK", "/api/campaigns/c1/handouts/h/file")
        .await
        .unwrap();
    assert_eq!((mime.as_str(), bytes), ("image/png", vec![1, 2, 3]));

    let (base, _) = one_shot_server("204 No Content", "application/json", Vec::new()).await;
    let out = AccountClient::new(&base)
        .relay("TOK", "DELETE", "/api/campaigns/c1/loot/x", None)
        .await
        .unwrap();
    assert!(out.is_null());
}

#[test]
fn the_campaign_list_reads_the_game_masters_name_and_whether_you_may_create() {
    use super::parse_campaign_list;
    let body = serde_json::json!({
        "canCreateCampaign": false,
        "campaigns": [
            { "role": "player", "dmName": "Dana", "campaign": { "id": "c1", "name": "Lost Mine" } },
            { "role": "dm", "campaign": { "id": "c2", "name": "Older server" } }
        ]
    });
    let list = parse_campaign_list(&body);
    assert!(!list.can_create);
    assert_eq!(list.items[0].dm_name.as_deref(), Some("Dana"));
    assert_eq!(list.items[1].dm_name, None);
    assert_eq!(
        list.items[0].unread_chat, 0,
        "a server that predates the counts says nothing"
    );
    // A server that predates the flag leaves creation allowed (it still refuses after submit).
    let old = serde_json::json!({ "campaigns": [] });
    assert!(parse_campaign_list(&old).can_create);
}

#[test]
fn status_carries_whether_creation_is_allowed() {
    let saved = Saved::default();
    assert_eq!(
        status_json(&saved, &[], false)["canCreateCampaign"],
        serde_json::json!(false)
    );
    assert_eq!(
        status_json(&saved, &[], true)["canCreateCampaign"],
        serde_json::json!(true)
    );
}

#[test]
fn the_user_agent_names_the_app_and_the_operating_system() {
    use super::{os_name_from_release, user_agent_for};
    let ubuntu = "NAME=\"Ubuntu\"\nVERSION_ID=\"26.04\"\nPRETTY_NAME=\"Ubuntu 26.04 LTS\"\n";
    assert_eq!(
        os_name_from_release(ubuntu).as_deref(),
        Some("Ubuntu 26.04")
    );
    // No version on the line: the name alone.
    assert_eq!(
        os_name_from_release("NAME=Arch Linux\n").as_deref(),
        Some("Arch Linux")
    );
    assert_eq!(os_name_from_release("nothing useful"), None);
    assert_eq!(
        user_agent_for("0.7.0", Some("Ubuntu 26.04"), "x86_64"),
        "vtt-chat-app/0.7.0 (Ubuntu 26.04; x86_64)"
    );
    // Unknown systems fall back to the compile-time name, never an empty bracket.
    assert_eq!(
        user_agent_for("0.7.0", None, "aarch64"),
        format!("vtt-chat-app/0.7.0 ({}; aarch64)", std::env::consts::OS)
    );
}

#[test]
fn status_never_contains_the_token() {
    let saved = Saved {
        server: Some("https://h".into()),
        session_token: Some("SECRET".into()),
        campaign_id: None,
        ..Saved::default()
    };
    let text = status_json(&saved, &[], true).to_string();
    assert!(!text.contains("SECRET"));
    assert!(text.contains("\"signedIn\":true"));
}

/// Against a real backend:
/// `VTT_TEST_SERVER=http://127.0.0.1:3111 VTT_TEST_EMAIL=… VTT_TEST_PASSWORD=… cargo test -- --ignored live_`
#[tokio::test]
#[ignore = "needs a running backend"]
async fn live_login_lists_campaigns_and_issues_a_voice_token() {
    let var = |k: &str| std::env::var(k).expect(k);
    let client = AccountClient::new(&var("VTT_TEST_SERVER"));
    let login = client
        .login(&var("VTT_TEST_EMAIL"), &var("VTT_TEST_PASSWORD"))
        .await
        .unwrap();
    let campaigns = client.campaigns(&login.session_token).await.unwrap().items;
    assert!(!campaigns.is_empty());
    let (url, token) = client
        .voice_token(&login.session_token, &campaigns[0].id)
        .await
        .unwrap();
    assert!(!url.is_empty() && !token.is_empty());
    let bad = client
        .login(&var("VTT_TEST_EMAIL"), "wrong password!!")
        .await;
    assert_eq!(bad.unwrap_err().code, "invalid_credentials");
    client.logout(&login.session_token).await;
    assert!(client.campaigns(&login.session_token).await.is_err());
}

#[test]
fn the_campaign_list_reads_the_dm_and_the_player_count_for_the_switcher() {
    use super::parse_campaign_list;
    let body = serde_json::json!({
        "campaigns": [
            { "role": "player", "dmName": "Dana", "dmUserId": "u1", "dmAvatarUrl": "/api/avatars/a", "playerCount": 4,
              "campaign": { "id": "c1", "name": "Lost Mine" } },
            { "role": "dm", "campaign": { "id": "c2", "name": "Older server" } }
        ]
    });
    let list = parse_campaign_list(&body);
    assert_eq!(list.items[0].dm_user_id.as_deref(), Some("u1"));
    assert_eq!(
        list.items[0].dm_avatar_url.as_deref(),
        Some("/api/avatars/a")
    );
    assert_eq!(list.items[0].player_count, Some(4));
    // A server that predates the fields sends none: the switcher then shows initials and no count.
    assert_eq!(list.items[1].dm_user_id, None);
    assert_eq!(list.items[1].dm_avatar_url, None);
    assert_eq!(list.items[1].player_count, None);
}

#[test]
fn the_campaign_list_carries_the_unread_counts_for_the_switcher() {
    use super::parse_campaign_list;
    let body = serde_json::json!({
        "campaigns": [
            { "role": "player", "unreadChat": 7, "unreadWhispers": 2, "campaign": { "id": "c1", "name": "A" } },
            { "role": "player", "unreadChat": "x", "campaign": { "id": "c2", "name": "B" } }
        ]
    });
    let list = parse_campaign_list(&body);
    assert_eq!(
        (list.items[0].unread_chat, list.items[0].unread_whispers),
        (7, 2)
    );
    assert_eq!(
        (list.items[1].unread_chat, list.items[1].unread_whispers),
        (0, 0)
    );
    let out = serde_json::to_value(&list.items[0]).unwrap();
    assert_eq!(out["unreadChat"], 7);
    assert_eq!(out["unreadWhispers"], 2);
}

#[test]
fn recall_paths_check_the_query_the_sessions_and_the_ids() {
    use super::{recall_passage_path, recall_search_path};
    assert_eq!(
        recall_search_path("c1", " the trader&cart ", "last3").unwrap(),
        "/api/campaigns/c1/recall?q=the%20trader%26cart&sessions=last3"
    );
    assert!(recall_search_path("c1", "ab", "all").is_err());
    assert!(recall_search_path("c1", &"x".repeat(201), "all").is_err());
    assert!(recall_search_path("c1", "trader", "drop table").is_err());
    assert!(recall_search_path("c1", "trader", "0b9e6c1e-1f00-4a5e-9a0c-2b7d1a2b3c4d").is_ok());
    assert!(recall_search_path("c/1", "trader", "all").is_err());
    assert_eq!(
        recall_passage_path("c1", "p-1").unwrap(),
        "/api/campaigns/c1/recall/passages/p-1"
    );
    assert!(recall_passage_path("c1", "../x").is_err());
}

#[test]
fn a_lore_upload_path_encodes_the_name_and_the_panel_may_reach_lore() {
    assert_eq!(
        crate::account::lore_upload_path("c1", "Session zero & more.md").unwrap(),
        "/api/campaigns/c1/lore/sources?name=Session+zero+%26+more.md"
    );
    assert!(crate::account::lore_upload_path("c1/../x", "n").is_err());
    assert_eq!(
        relay_path("c1", "lore/review/i-1").unwrap(),
        "/api/campaigns/c1/lore/review/i-1"
    );
}

#[test]
fn portrait_paths_check_every_id() {
    use super::portrait_path;
    assert_eq!(
        portrait_path("c1", "ch-1", None).unwrap(),
        "/api/campaigns/c1/characters/ch-1/portrait"
    );
    assert_eq!(
        portrait_path("c1", "ch-1", Some("l_2")).unwrap(),
        "/api/campaigns/c1/characters/ch-1/portrait/lines/l_2"
    );
    assert!(portrait_path("c1", "../x", None).is_err());
    assert!(portrait_path("c/1", "ch-1", None).is_err());
    assert!(portrait_path("c1", "ch-1", Some("a/b")).is_err());
}
