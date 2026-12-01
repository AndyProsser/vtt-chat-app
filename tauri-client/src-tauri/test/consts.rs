#[test]
fn the_protocol_version_matches_the_shared_typescript_constant() {
    let ts = include_str!("../../../shared/src/consts/index.ts");
    let line = ts
        .lines()
        .find(|l| l.starts_with("export const PROTOCOL_VERSION"))
        .expect("shared/src/consts/index.ts defines PROTOCOL_VERSION");
    let n: u32 = line
        .split('=')
        .nth(1)
        .and_then(|v| v.trim().trim_end_matches(';').parse().ok())
        .expect("a number");
    assert_eq!(n, super::PROTOCOL_VERSION);
}
