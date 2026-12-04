use super::kept_server;
use crate::account::Saved;

fn saved() -> Saved {
    Saved {
        server: Some("https://play.example.com".into()),
        ..Saved::default()
    }
}

#[test]
fn an_ordinary_sign_out_keeps_the_server_so_the_next_sign_in_needs_only_credentials() {
    assert_eq!(
        kept_server(&saved(), false).as_deref(),
        Some("https://play.example.com")
    );
}

#[test]
fn changing_server_forgets_it_so_the_app_stops_checking_the_old_one() {
    assert_eq!(kept_server(&saved(), true), None);
}
