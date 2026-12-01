use super::*;
use serde_json::json;

#[test]
fn play_gain_is_volume_times_level_and_loops_are_marked() {
    let d = json!({"playId":"p","takeId":"t","mode":"loop","volume":0.5,"level":0.5});
    assert_eq!(
        plan("sound.play", &d, "me"),
        vec![Action::Play {
            play_id: "p".into(),
            take_id: "t".into(),
            looping: true,
            gain: 0.25,
            scene: false
        }]
    );
    let layered =
        json!({"playId":"p","takeId":"t","mode":"oneshot","volume":1,"level":1,"layerId":"l1"});
    assert!(matches!(
        &plan("sound.play", &layered, "me")[0],
        Action::Play { scene: true, .. }
    ));
    let one = json!({"playId":"p","takeId":"t","mode":"oneshot","volume":1,"level":1});
    assert!(matches!(
        &plan("sound.play", &one, "me")[0],
        Action::Play { looping: false, .. }
    ));
}

#[test]
fn stop_with_and_without_an_id() {
    assert_eq!(
        plan("sound.stop", &json!({"playId":"p"}), "me"),
        vec![Action::Stop("p".into())]
    );
    assert_eq!(
        plan("sound.stop", &json!({"playId":null}), "me"),
        vec![Action::StopAll]
    );
    assert_eq!(
        plan("scene.stopped", &json!({}), "me"),
        vec![Action::StopAll]
    );
}

#[test]
fn only_my_own_gain_applies() {
    let mine = json!({"player":{"userId":"me","gain":1.5}});
    let theirs = json!({"player":{"userId":"you","gain":0.0}});
    assert_eq!(plan("sound.volume", &mine, "me"), vec![Action::MyGain(1.5)]);
    assert!(plan("sound.volume", &theirs, "me").is_empty());
    assert_eq!(
        plan("sound.volume", &json!({"master":0.4}), "me"),
        vec![Action::Master(0.4)]
    );
}

#[test]
fn sound_state_rebuilds_everything() {
    let d = json!({
        "master": 0.8,
        "gains": {"me": 0.5},
        "loops": [{"playId":"p","takeId":"t","mode":"loop","volume":1,"level":1}]
    });
    let actions = plan("sound.state", &d, "me");
    assert_eq!(actions[0], Action::StopAll);
    assert_eq!(actions[1], Action::Master(0.8));
    assert_eq!(actions[2], Action::MyGain(0.5));
    assert!(matches!(actions[3], Action::Play { looping: true, .. }));
}

#[test]
fn malformed_or_unrelated_frames_do_nothing() {
    assert!(plan("sound.play", &json!({"playId":"p"}), "me").is_empty());
    assert!(plan("chat.message", &json!({}), "me").is_empty());
}

#[test]
fn only_the_dm_in_the_roster_is_the_dm() {
    let roster = json!({ "members": [
        { "userId": "dm1", "role": "dm" },
        { "userId": "p1", "role": "player" },
    ]});
    assert!(self_is_dm(&roster, "dm1"));
    assert!(!self_is_dm(&roster, "p1"));
    assert!(!self_is_dm(&roster, "stranger"));
    assert!(!self_is_dm(&json!({}), "dm1"));
    assert!(!self_is_dm(&json!({ "members": "no" }), "dm1"));
}

#[test]
fn take_ids_must_be_plain() {
    assert!(plain_id("3f2a-9b_c"));
    for bad in ["", "../x", "a/b", "a b", "a?b"] {
        assert!(!plain_id(bad), "{bad:?}");
    }
}
