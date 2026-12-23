use super::*;

#[test]
fn only_plain_ids_become_window_labels() {
    assert!(is_plain_id("a1b2-c3_d4"));
    assert!(!is_plain_id(""));
    assert!(!is_plain_id("../x"));
    assert!(!is_plain_id("a b"));
    assert!(!is_plain_id(&"x".repeat(65)));
}

#[test]
fn a_window_is_never_taller_than_the_screen_allows() {
    assert_eq!(
        fit_size((400.0, 540.0), Some((1920.0, 1080.0))),
        (400.0, 540.0)
    );
    assert_eq!(
        fit_size((400.0, 540.0), Some((1280.0, 500.0))),
        (400.0, 450.0)
    );
    assert_eq!(
        fit_size((2000.0, 540.0), Some((1000.0, 1000.0))),
        (900.0, 540.0)
    );
    assert_eq!(fit_size((400.0, 540.0), None), (400.0, 540.0));
}

#[test]
fn secondary_panels_are_exactly_the_closed_set() {
    let names: Vec<_> = PANELS.iter().map(|p| p.name).collect();
    assert_eq!(
        names,
        [
            "settings",
            "handouts",
            "history",
            "inventory",
            "campaign",
            "help",
            "soundboard",
            "recall",
            "lore",
            "map"
        ]
    );
    assert!(panel("chat").is_none());
    assert!(panel("main").is_none(), "main has its own opener");
    assert!(panel("../etc").is_none());
    for (i, a) in PANELS.iter().enumerate() {
        assert!(PANELS[i + 1..].iter().all(|b| b.name != a.name));
    }
}

/// The show-or-hide key hides the window only when the player is looking at it. Anywhere else (closed, minimised,
/// behind another window) the same press brings it forward.
#[test]
fn the_window_key_hides_only_a_window_in_front() {
    assert!(toggle_hides(true, false, true));
    assert!(!toggle_hides(false, false, false), "not open");
    assert!(!toggle_hides(true, true, true), "minimised");
    assert!(!toggle_hides(true, false, false), "behind another window");
}
