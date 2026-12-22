use super::*;

#[test]
fn the_entry_is_hidden_and_quotes_a_path_with_spaces() {
    let e = entry("/home/a b/VTT \"Chat\".AppImage");
    assert!(e.contains("Name=VTT Chat\n"));
    assert!(e.contains("NoDisplay=true\n"));
    assert!(e.contains(r#"Exec="/home/a b/VTT \\"Chat\\".AppImage""#));
}

#[test]
fn a_percent_sign_is_not_read_as_a_field_code() {
    assert!(entry("/a/50%.AppImage").contains(r#"Exec="/a/50%%.AppImage""#));
}

#[test]
fn writing_twice_leaves_one_file() {
    let data = tempfile::tempdir().unwrap();
    write(data.path(), "/opt/vtt").unwrap();
    write(data.path(), "/opt/vtt").unwrap();
    let files: Vec<_> = std::fs::read_dir(data.path().join("applications"))
        .unwrap()
        .map(|f| f.unwrap().file_name())
        .collect();
    assert_eq!(files, ["app.vttchat.desktop.desktop"]);
    let text =
        std::fs::read_to_string(data.path().join("applications/app.vttchat.desktop.desktop"))
            .unwrap();
    assert_eq!(text, entry("/opt/vtt"));
}
