use super::*;

#[test]
fn a_locale_gives_its_language_and_region_then_the_bare_language() {
    assert_eq!(languages_for("en_AU.UTF-8"), ["en_AU", "en"]);
    assert_eq!(languages_for("de_DE@euro"), ["de_DE", "de"]);
    assert_eq!(languages_for("fr"), ["fr"]);
}

#[test]
fn no_real_locale_leaves_webkits_own_default() {
    assert!(languages_for("").is_empty());
    assert!(languages_for("C").is_empty());
    assert!(languages_for("C.UTF-8").is_empty());
    assert!(languages_for("POSIX").is_empty());
}
