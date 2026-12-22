use super::*;

#[test]
fn holding_opens_a_muted_mic_and_letting_go_shuts_it() {
    let p = Ptt::default();
    assert_eq!(p.press(true), Some(false));
    assert_eq!(p.release(), Some(true));
}

#[test]
fn an_open_mic_is_left_alone_both_ways() {
    let p = Ptt::default();
    assert_eq!(p.press(false), None);
    assert_eq!(p.release(), None);
}

#[test]
fn the_repeats_of_a_held_key_do_nothing() {
    let p = Ptt::default();
    assert_eq!(p.press(true), Some(false));
    assert_eq!(p.press(false), None);
    assert_eq!(p.press(false), None);
    assert_eq!(p.release(), Some(true), "still remembers it was muted");
    assert_eq!(p.release(), None, "a second release is nothing");
}

#[test]
fn someone_else_changing_the_mute_wins_over_the_release() {
    let p = Ptt::default();
    p.press(true);
    p.overridden();
    assert_eq!(p.press(true), None, "the key is still down");
    assert_eq!(p.release(), None);
    assert_eq!(p.press(true), Some(false), "the next hold works again");
}
