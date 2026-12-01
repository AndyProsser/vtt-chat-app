use super::*;

fn quiet(from: u16, to: u16) -> NotifyPrefs {
    NotifyPrefs {
        quiet: Some(QuietHours { from, to }),
        ..Default::default()
    }
}

#[test]
fn everything_is_on_with_no_quiet_hours_by_default() {
    let p = NotifyPrefs::default();
    assert!(p.chat && p.whispers && p.table && p.sessions);
    assert!(p.join_requests && p.join_decisions);
    assert!(!p.is_quiet(3 * 60));
}

#[test]
fn a_daytime_window_is_quiet_from_its_start_up_to_its_end() {
    let p = quiet(9 * 60, 17 * 60);
    assert!(!p.is_quiet(8 * 60 + 59));
    assert!(p.is_quiet(9 * 60));
    assert!(p.is_quiet(16 * 60 + 59));
    assert!(!p.is_quiet(17 * 60));
}

#[test]
fn an_overnight_window_wraps_past_midnight() {
    let p = quiet(22 * 60, 8 * 60);
    assert!(p.is_quiet(23 * 60));
    assert!(p.is_quiet(0));
    assert!(p.is_quiet(7 * 60 + 59));
    assert!(!p.is_quiet(8 * 60));
    assert!(!p.is_quiet(21 * 60 + 59));
}

#[test]
fn an_empty_or_out_of_range_window_is_cleaned_up() {
    assert_eq!(quiet(600, 600).cleaned().quiet, None);
    let q = quiet(5000, 30).cleaned().quiet.unwrap();
    assert_eq!((q.from, q.to), (MINUTES_PER_DAY - 1, 30));
}

#[test]
fn an_old_or_partial_file_keeps_the_defaults_for_what_it_lacks() {
    let p: NotifyPrefs = serde_json::from_str(r#"{"whispers":false}"#).unwrap();
    assert!(!p.whispers);
    assert!(p.chat && p.table && p.sessions && p.join_requests && p.join_decisions);
}

#[test]
fn it_saves_and_loads() {
    let dir = std::env::temp_dir().join(format!("vtt-notify-{}", std::process::id()));
    let p = NotifyPrefs {
        chat: false,
        ..quiet(60, 120)
    };
    p.save(&dir).unwrap();
    assert_eq!(NotifyPrefs::load(&dir), p);
    let _ = std::fs::remove_dir_all(&dir);
}
