use serde_json::json;

use super::availability_from;

#[test]
fn reads_recall_from_a_dm_snapshot_and_from_its_event() {
    let snap = |r: &str| json!({ "t": "snapshot", "d": { "recall": r } });
    assert_eq!(availability_from(&snap("ready")), Some(true));
    assert_eq!(availability_from(&snap("learning")), Some(true));
    assert_eq!(availability_from(&snap("off")), Some(false));
    // A player's snapshot has no `recall`: Recall is not theirs.
    assert_eq!(
        availability_from(&json!({ "t": "snapshot", "d": {} })),
        Some(false)
    );
    assert_eq!(
        availability_from(&json!({ "t": "recall.state", "d": { "state": "off" } })),
        Some(false)
    );
    assert_eq!(
        availability_from(&json!({ "t": "chat.message", "d": {} })),
        None
    );
}
