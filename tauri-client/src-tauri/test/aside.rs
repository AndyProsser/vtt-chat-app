use super::*;
use serde_json::json;

#[test]
fn a_talk_involves_only_the_dm_and_the_player_in_it() {
    let state = json!({ "aside": { "dmId": "d", "playerId": "p", "startedAt": 5 } });
    assert!(involves(&state, "d"));
    assert!(involves(&state, "p"));
    assert!(!involves(&state, "other"));
}

#[test]
fn no_talk_involves_nobody() {
    assert!(!involves(&json!({ "aside": null }), "d"));
    assert!(!involves(&json!({}), "d"));
    assert!(!involves(&json!({ "aside": { "dmId": "d" } }), "d"));
}
