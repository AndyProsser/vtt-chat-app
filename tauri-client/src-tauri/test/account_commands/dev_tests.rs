use super::{dev_signin_from, require_dev};

#[test]
fn dev_mode_is_only_on_for_exactly_one() {
    assert!(dev_signin_from(Some("1")));
    for off in [Some("0"), None, Some("true"), Some("")] {
        assert!(!dev_signin_from(off), "{off:?}");
    }
}

#[test]
fn password_paths_say_dev_only_when_dev_mode_is_off() {
    let err = require_dev(false).unwrap_err();
    assert_eq!(err.code, "dev_only");
    assert_eq!(
        err.message,
        "password sign-in is only available in developer mode"
    );
    assert!(require_dev(true).is_ok());
}
