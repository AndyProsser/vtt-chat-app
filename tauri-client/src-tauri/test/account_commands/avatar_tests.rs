use super::is_avatar_id;

#[test]
fn only_uuid_shaped_ids_are_fetched() {
    assert!(is_avatar_id("0b1f3a52-6c1e-4d57-9a64-0c2f7d3e8a11"));
    assert!(!is_avatar_id("../../etc/passwd"));
    assert!(!is_avatar_id("0b1f3a52-6c1e-4d57-9a64-0c2f7d3e8a1/"));
    assert!(!is_avatar_id(""));
}
