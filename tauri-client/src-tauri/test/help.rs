use super::*;

#[test]
fn only_the_player_and_dm_guides_are_offered() {
    assert_eq!(guide_file("player"), Some("PLAYER-GUIDE.md"));
    assert_eq!(guide_file("dm"), Some("DM-GUIDE.md"));
    assert_eq!(guide_file("install"), Some("INSTALLING-THE-APP.md"));
    assert_eq!(guide_file("operator"), None);
    assert_eq!(guide_file("../etc/passwd"), None);
}

#[test]
fn finds_the_pictures_a_guide_uses_once_each_in_order() {
    let md = r#"<img src="../images/screens/a.png" alt="A" width="420"> and ![B](../images/screens/b.jpg)
<img src="../images/screens/a.png"> again, and [a link](DM-GUIDE.md) and ![x](https://evil.test/x.png)"#;
    assert_eq!(
        image_paths(md),
        vec!["../images/screens/a.png", "../images/screens/b.jpg"]
    );
}

#[test]
fn ignores_paths_that_climb_out_or_are_not_pictures() {
    let md = "![x](../images/../../secret.png) ![y](../images/screens/notes.txt) ![z](../images/screens/ok.webp)";
    assert_eq!(image_paths(md), vec!["../images/screens/ok.webp"]);
}

#[test]
fn a_picture_becomes_a_data_url() {
    assert_eq!(
        data_url("image/png", &[1, 2, 3]),
        "data:image/png;base64,AQID"
    );
}

#[test]
fn the_cache_file_is_per_server_and_guide_and_has_no_path_in_it() {
    let a = cache_name("https://vtt.example.com:8443", "dm");
    let b = cache_name("https://other.example", "dm");
    assert_ne!(a, b);
    assert!(a.ends_with("-dm.json"));
    assert!(a
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.'));
}

#[test]
fn a_kept_copy_round_trips_and_a_missing_one_is_none() {
    let dir = std::env::temp_dir().join(format!("vtt-help-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    assert!(read_kept(&dir, "https://a.test", "dm").is_none());
    let kept = Kept {
        text: "# DM guide".into(),
        images: HashMap::from([(
            "../images/screens/a.png".into(),
            "data:image/png;base64,AA==".into(),
        )]),
    };
    write_kept(&dir, "https://a.test", "dm", &kept);
    let back = read_kept(&dir, "https://a.test", "dm").expect("kept copy");
    assert_eq!(back.text, "# DM guide");
    assert_eq!(back.images.len(), 1);
    assert!(read_kept(&dir, "https://b.test", "dm").is_none());
    let _ = std::fs::remove_dir_all(&dir);
}
