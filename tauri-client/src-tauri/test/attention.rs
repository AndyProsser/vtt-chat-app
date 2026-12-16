use super::*;
use serde_json::json;

const ME: &str = "me";
static DEFAULTS: NotifyPrefs = NotifyPrefs {
    chat: true,
    whispers: true,
    table: true,
    sessions: true,
    join_requests: true,
    join_decisions: true,
    quiet: None,
};
fn away(in_game: bool) -> Context<'static> {
    Context {
        self_id: ME,
        in_game,
        attended: false,
        prefs: &DEFAULTS,
        minute: 12 * 60,
    }
}
fn with_prefs(in_game: bool, prefs: &'static NotifyPrefs) -> Context<'static> {
    Context {
        prefs,
        ..away(in_game)
    }
}
fn table(t: &str, data: Value) -> ServerEvent {
    ServerEvent::Table { t: t.into(), data }
}
fn public(from: &str) -> ServerEvent {
    ServerEvent::ChatMessage {
        campaign_id: "c".into(),
        seq: 1,
        data: json!({ "from": { "userId": from, "name": "Aria" }, "text": "hello" }),
    }
}
fn whisper(from: &str) -> ServerEvent {
    table(
        "chat.whisper",
        json!({ "from": { "userId": from, "name": "Aria" }, "text": "the key is cursed" }),
    )
}

#[test]
fn nothing_happens_while_the_player_is_looking() {
    let looking = Context {
        attended: true,
        ..away(true)
    };
    assert_eq!(classify(&public("them"), &looking), Attention::default());
    assert_eq!(classify(&whisper("them"), &looking), Attention::default());
}

#[test]
fn public_chat_from_someone_else_is_unread_with_no_pop_up_even_outside_a_game() {
    let a = classify(&public("them"), &away(false));
    assert!(a.unread);
    assert_eq!(a.notify, None);
    assert_eq!(classify(&public(ME), &away(false)), Attention::default());
}

#[test]
fn a_line_the_server_wrote_about_the_table_is_not_unread_chat() {
    // "Mira joined Cellar": a notice has no sender, so it must never light the unread dot.
    let notice = ServerEvent::ChatMessage {
        campaign_id: "c".into(),
        seq: 1,
        data: json!({ "from": { "userId": "", "name": "" }, "text": "Mira joined Cellar", "kind": "notice" }),
    };
    assert_eq!(classify(&notice, &away(false)), Attention::default());
}

#[test]
fn a_whisper_counts_and_pops_up_only_in_game() {
    let in_game = classify(&whisper("them"), &away(true));
    assert!(in_game.unread);
    assert_eq!(
        in_game.notify,
        Some(("Whisper from Aria".into(), "the key is cursed".into()))
    );
    assert_eq!(
        classify(&whisper("them"), &away(false)),
        Attention::default()
    );
    assert_eq!(classify(&whisper(ME), &away(true)), Attention::default());
}

#[test]
fn handouts_and_loot_matter_only_in_game() {
    let handout = table("handout.shown", json!({ "title": "Crypt map" }));
    assert!(classify(&handout, &away(true)).unread);
    assert_eq!(
        classify(&handout, &away(true)).notify,
        Some(("A handout was shared".into(), "Crypt map".into()))
    );
    assert_eq!(classify(&handout, &away(false)), Attention::default());
    let loot = table("loot.dropped", json!({ "name": "Ring" }));
    assert!(classify(&loot, &away(true)).unread);
    assert_eq!(classify(&loot, &away(true)).notify, None);
    assert_eq!(classify(&loot, &away(false)), Attention::default());
}

#[test]
fn a_re_dropped_item_counts_like_a_drop_and_a_gift_from_the_dm_pops_up() {
    let again = table("loot.redropped", json!({ "name": "Ring" }));
    assert!(classify(&again, &away(true)).unread);
    assert_eq!(classify(&again, &away(false)), Attention::default());
    let gift = table(
        "notification",
        json!({ "kind": "loot_given", "title": "The DM gave you Wand", "body": "Add it to your sheet." }),
    );
    // Stored for people who were away, so it is not tied to being in the game.
    for game in [true, false] {
        assert_eq!(
            classify(&gift, &away(game)).notify,
            Some((
                "The DM gave you Wand".into(),
                "Add it to your sheet.".into()
            ))
        );
    }
    static NO_TABLE: NotifyPrefs = NotifyPrefs {
        table: false,
        ..DEFAULTS
    };
    assert_eq!(
        classify(&gift, &with_prefs(true, &NO_TABLE)),
        Attention::default()
    );
}

#[test]
fn session_reminders_and_summaries_always_pop_up_and_rsvps_never_do() {
    let reminder = table(
        "notification",
        json!({ "kind": "session.reminder", "title": "Session 4 in an hour", "body": "Thursday 7 pm" }),
    );
    for game in [true, false] {
        assert_eq!(
            classify(&reminder, &away(game)).notify,
            Some(("Session 4 in an hour".into(), "Thursday 7 pm".into()))
        );
    }
    let rsvp = table(
        "notification",
        json!({ "kind": "rsvp.changed", "title": "x" }),
    );
    assert_eq!(classify(&rsvp, &away(true)), Attention::default());
}

#[test]
fn a_kind_the_player_turned_off_is_ignored() {
    static NO_CHAT: NotifyPrefs = NotifyPrefs {
        chat: false,
        ..DEFAULTS
    };
    static NO_WHISPERS: NotifyPrefs = NotifyPrefs {
        whispers: false,
        ..DEFAULTS
    };
    static NO_TABLE: NotifyPrefs = NotifyPrefs {
        table: false,
        ..DEFAULTS
    };
    static NO_SESSIONS: NotifyPrefs = NotifyPrefs {
        sessions: false,
        ..DEFAULTS
    };
    static NO_JOIN_REQUESTS: NotifyPrefs = NotifyPrefs {
        join_requests: false,
        ..DEFAULTS
    };
    static NO_JOIN_DECISIONS: NotifyPrefs = NotifyPrefs {
        join_decisions: false,
        ..DEFAULTS
    };
    let ask = table(
        "notification",
        json!({ "kind": "join_request", "title": "Pip asked to join", "body": "Hi" }),
    );
    let answer = table(
        "notification",
        json!({ "kind": "join_decision", "title": "You're in" }),
    );
    assert!(classify(&ask, &away(false)).notify.is_some());
    assert!(classify(&answer, &away(false)).notify.is_some());
    assert_eq!(
        classify(&ask, &with_prefs(false, &NO_JOIN_REQUESTS)),
        Attention::default()
    );
    assert!(classify(&ask, &with_prefs(false, &NO_JOIN_DECISIONS))
        .notify
        .is_some());
    assert_eq!(
        classify(&answer, &with_prefs(false, &NO_JOIN_DECISIONS)),
        Attention::default()
    );
    assert_eq!(
        classify(&public("them"), &with_prefs(false, &NO_CHAT)),
        Attention::default()
    );
    assert_eq!(
        classify(&whisper("them"), &with_prefs(true, &NO_WHISPERS)),
        Attention::default()
    );
    let handout = table("handout.shown", json!({ "title": "Map" }));
    assert_eq!(
        classify(&handout, &with_prefs(true, &NO_TABLE)),
        Attention::default()
    );
    let loot = table("loot.dropped", json!({ "name": "Ring" }));
    assert_eq!(
        classify(&loot, &with_prefs(true, &NO_TABLE)),
        Attention::default()
    );
    let reminder = table(
        "notification",
        json!({ "kind": "session.reminder", "title": "Soon", "body": "7 pm" }),
    );
    assert_eq!(
        classify(&reminder, &with_prefs(false, &NO_SESSIONS)),
        Attention::default()
    );
}

#[test]
fn quiet_hours_silence_pop_ups_but_the_dot_still_shows() {
    static NIGHT: NotifyPrefs = NotifyPrefs {
        quiet: Some(crate::notify_prefs::QuietHours {
            from: 22 * 60,
            to: 8 * 60,
        }),
        ..DEFAULTS
    };
    let at_night = Context {
        minute: 23 * 60,
        ..with_prefs(true, &NIGHT)
    };
    let a = classify(&whisper("them"), &at_night);
    assert!(a.unread);
    assert_eq!(a.notify, None);
    let reminder = table(
        "notification",
        json!({ "kind": "session.reminder", "title": "Soon", "body": "7 pm" }),
    );
    assert_eq!(classify(&reminder, &at_night).notify, None);
    let by_day = with_prefs(true, &NIGHT);
    assert!(classify(&whisper("them"), &by_day).notify.is_some());
}

#[test]
fn long_text_is_cut_to_one_short_line() {
    let long = "word ".repeat(60);
    let a = classify(
        &table(
            "chat.whisper",
            json!({ "from": { "userId": "them", "name": "A" }, "text": long }),
        ),
        &away(true),
    );
    let body = a.notify.unwrap().1;
    assert!(body.chars().count() <= NOTE_CHARS + 1);
    assert!(body.ends_with('…'));
    assert!(!body.contains('\n'));
}

#[test]
fn a_mute_request_always_pops_up_because_the_window_is_usually_hidden() {
    let ask = table("player.muteRequested", json!({}));
    let got = classify(&ask, &away(true)).notify.expect("a pop-up");
    assert!(got.1.contains("unmute"), "it says how to undo it");
    assert!(!classify(&ask, &away(true)).unread, "no unread dot for it");
    assert_eq!(classify(&ask, &away(false)), Attention::default());
}

#[test]
fn a_finished_lore_import_pops_up_unless_session_news_is_off() {
    let ready = table(
        "lore.state",
        json!({ "campaignId": "c1", "reviewReady": true }),
    );
    let attention = classify(&ready, &away(false));
    assert_eq!(
        attention.notify.map(|(title, _)| title).as_deref(),
        Some("Lore Import is ready to review")
    );
    let progress = table(
        "lore.state",
        json!({ "campaignId": "c1", "reviewReady": false }),
    );
    assert_eq!(classify(&progress, &away(false)), Attention::default());
    static NO_SESSIONS: std::sync::LazyLock<NotifyPrefs> =
        std::sync::LazyLock::new(|| NotifyPrefs {
            sessions: false,
            ..NotifyPrefs::default()
        });
    assert_eq!(
        classify(&ready, &with_prefs(false, &NO_SESSIONS)),
        Attention::default()
    );
}
