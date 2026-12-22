use super::*;

#[test]
fn a_refusal_is_explained() {
    assert!(why("Portal request cancelled").contains("dialog was closed"));
    assert!(why("anything else").contains("anything else"));
}
