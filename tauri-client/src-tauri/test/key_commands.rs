use super::*;
use tauri_plugin_global_shortcut::Shortcut;

#[test]
fn the_view_lists_every_action_with_its_key() {
    let view = view(&KeysState::default());
    assert_eq!(view.source, "app");
    let got: Vec<_> = view
        .actions
        .iter()
        .map(|a| (a.id, a.key.clone().unwrap()))
        .collect();
    assert_eq!(got[0], ("push-to-talk", "Ctrl+Alt+V".to_string()));
    assert_eq!(got[4], ("open-recall", "Ctrl+Shift+R".to_string()));
    assert_eq!(got.len(), 5);
}

#[test]
fn on_wayland_the_view_shows_what_the_desktop_gave() {
    let state = KeysState {
        desktop: Some(HashMap::from([(
            KeyAction::PushToTalk,
            "Press <Control><Alt>v".to_string(),
        )])),
        ..KeysState::default()
    };
    let view = view(&state);
    assert_eq!(view.source, "desktop");
    assert_eq!(view.actions[0].key.as_deref(), Some("Ctrl+Alt+V"));
    assert!(view.actions[1..].iter().all(|a| a.key.is_none()));
}

#[test]
fn every_key_the_app_allows_can_be_registered_with_the_system() {
    let mut keys: Vec<String> = ('A'..='Z').chain('0'..='9').map(String::from).collect();
    keys.extend((1..=24).map(|n| format!("F{n}")));
    keys.extend(["Space", "Insert", "Home", "End", "PageUp", "PageDown"].map(String::from));
    for key in keys {
        let chord = crate::keys::Chord::parse(&format!("Ctrl+Alt+Shift+Super+{key}")).unwrap();
        assert!(
            chord.to_string().parse::<Shortcut>().is_ok(),
            "{chord} is not understood"
        );
    }
}
