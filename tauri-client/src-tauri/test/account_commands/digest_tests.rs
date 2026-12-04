use super::digest_view;
use serde_json::json;

#[test]
fn the_digest_is_offered_only_when_the_server_has_mail_and_reflects_the_account_setting() {
    let me_on = json!({ "user": { "emailDigest": true } });
    let me_off = json!({ "user": { "emailDigest": false } });
    let mail = json!({ "mail": true, "oidc": false });
    let no_mail = json!({ "mail": false });
    assert_eq!(
        digest_view(&me_on, &mail),
        json!({ "available": true, "enabled": true })
    );
    assert_eq!(
        digest_view(&me_off, &mail),
        json!({ "available": true, "enabled": false })
    );
    assert_eq!(
        digest_view(&me_on, &no_mail),
        json!({ "available": false, "enabled": true })
    );
}

#[test]
fn a_server_that_says_nothing_offers_nothing_and_counts_as_off() {
    assert_eq!(
        digest_view(&json!({}), &json!({})),
        json!({ "available": false, "enabled": false })
    );
}
