use super::*;

fn parsed() -> Catalog {
    serde_json::from_str(SOURCE).expect("voices.json parses")
}

#[test]
fn the_shipped_catalogue_is_valid() {
    parsed().validate().expect("voices.json is valid");
    let _ = catalog();
}

#[test]
fn the_shipped_catalogue_has_the_voices_and_presets_players_know() {
    let c = parsed();
    let characters: Vec<_> = c.characters.iter().map(|c| c.name.as_str()).collect();
    assert_eq!(
        characters,
        [
            "normal",
            "giant",
            "imp",
            "robot",
            "demon",
            "dragon",
            "god",
            "drunk",
            "authoritative"
        ]
    );
    let tones: Vec<_> = c.tones.iter().map(|t| t.name.as_str()).collect();
    assert_eq!(tones, ["off", "natural", "warm", "broadcast"]);
    assert_eq!(c.tones[c.default_tone_index()].name, "natural");
}

#[test]
fn the_panel_view_lists_names_labels_icons_and_tips_but_no_numbers() {
    let panel = parsed().panel();
    assert_eq!(panel.characters.len(), 9);
    assert_eq!(panel.characters[0].name, "normal");
    assert!(panel
        .characters
        .iter()
        .all(|c| !c.label.is_empty() && !c.icon.is_empty() && !c.tip.is_empty()));
    assert_eq!(panel.default_tone, "natural");
    assert!(panel.tones.iter().all(|t| !t.hint.is_empty()));
}

fn with(edit: impl FnOnce(&mut Catalog)) -> Result<(), String> {
    let mut c = parsed();
    edit(&mut c);
    c.validate()
}

#[test]
fn a_catalogue_that_would_play_wrongly_is_refused() {
    // Repeated name.
    assert!(with(|c| c.characters[2].name = "giant".into()).is_err());
    // `normal` must come first and do nothing.
    assert!(with(|c| c.characters.swap(0, 1)).is_err());
    // A pitch that is not first.
    assert!(with(|c| c.characters[5].stages.swap(0, 1)).is_err());
    // An echo that never settles.
    assert!(with(|c| {
        c.characters[5].stages[3] = Stage::Echo {
            ms: 70.0,
            feedback: 1.5,
            mix: 0.3,
        }
    })
    .is_err());
    // Two defaults, or none.
    assert!(with(|c| c.tones[2].default = true).is_err());
    assert!(with(|c| c.tones[1].default = false).is_err());
    // A tone that is not `off` needs its compressor.
    assert!(with(|c| c.tones[3].compressor = None).is_err());
    // A band outside the audible range.
    assert!(with(|c| {
        c.tones[1].bands[0] = Band::LowShelf {
            hz: 90_000.0,
            db: 3.0,
        }
    })
    .is_err());
}

#[test]
fn a_misspelt_field_is_an_error_not_a_silent_default() {
    let bad = SOURCE.replace("\"feedback\"", "\"feedbak\"");
    assert!(serde_json::from_str::<Catalog>(&bad).is_err());
}
