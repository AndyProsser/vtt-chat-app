use super::*;

fn parse(args: &[&str]) -> Option<Request> {
    let mut all = vec!["vtt-chat-app".to_string()];
    all.extend(args.iter().map(|a| a.to_string()));
    parse_args(&all)
}

#[test]
fn an_ordinary_launch_is_not_a_request() {
    assert_eq!(parse(&[]), None);
    assert_eq!(parse(&["--hidden"]), None);
    assert_eq!(parse(&["vtt-chat://join/abc"]), None);
}

#[test]
fn status_and_the_actions_are_recognised() {
    assert_eq!(parse(&["--status"]), Some(Request::Status));
    for (name, action) in [
        ("toggle-mute", HotkeyAction::ToggleMute),
        ("toggle_mute", HotkeyAction::ToggleMute),
        ("end-aside", HotkeyAction::EndAside),
        ("open-recall", HotkeyAction::OpenRecall),
    ] {
        assert_eq!(parse(&["--action", name]), Some(Request::Action(action)));
        let joined = format!("--action={name}");
        assert_eq!(parse(&[&joined]), Some(Request::Action(action)));
    }
}

// A press whose release never arrives would leave the microphone open.
#[test]
fn push_to_talk_cannot_be_triggered_from_outside() {
    for name in [
        "push-to-talk-pressed",
        "push_to_talk_pressed",
        "push-to-talk-released",
    ] {
        assert!(
            matches!(parse(&["--action", name]), Some(Request::Invalid(_))),
            "{name}"
        );
    }
}

#[test]
fn a_typo_or_a_missing_name_is_refused_with_the_choices() {
    for args in [&["--action"][..], &["--action", "mutee"], &["--action="]] {
        let Some(Request::Invalid(message)) = parse(args) else {
            panic!("{args:?}");
        };
        assert!(message.contains("toggle-mute"), "{message}");
    }
}

#[test]
fn nothing_published_means_not_running() {
    let dir = tempfile::tempdir().unwrap();
    assert_eq!(read(dir.path()), Status::default());
    assert!(!read(dir.path()).running);
}

#[test]
fn what_the_running_app_publishes_is_what_is_read() {
    let dir = tempfile::tempdir().unwrap();
    let publisher = Publisher::start(dir.path()).unwrap();
    let status = Status {
        running: true,
        connected: true,
        in_voice: true,
        muted: true,
        recording: "paused".into(),
        unread: 3,
    };
    publisher.publish(&status);
    assert_eq!(read(dir.path()), status);
    assert_eq!(
        serde_json::to_string(&read(dir.path())).unwrap(),
        r#"{"running":true,"connected":true,"inVoice":true,"muted":true,"recording":"paused","unread":3}"#
    );
}

// A crash leaves the file behind; the lock goes with the process, so it is not believed.
#[test]
fn a_file_left_by_an_app_that_has_gone_is_not_believed() {
    let dir = tempfile::tempdir().unwrap();
    let publisher = Publisher::start(dir.path()).unwrap();
    publisher.publish(&Status {
        running: true,
        connected: true,
        ..Status::default()
    });
    drop(publisher);
    assert_eq!(read(dir.path()), Status::default());
}

#[test]
fn a_new_run_does_not_show_the_last_runs_state() {
    let dir = tempfile::tempdir().unwrap();
    let first = Publisher::start(dir.path()).unwrap();
    first.publish(&Status {
        running: true,
        unread: 9,
        ..Status::default()
    });
    drop(first);
    let _second = Publisher::start(dir.path()).unwrap();
    let now = read(dir.path());
    assert!(now.running);
    assert_eq!(now.unread, 0);
}
