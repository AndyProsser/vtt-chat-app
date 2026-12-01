use super::*;

fn entry(id: &str) -> DeviceEntry {
    DeviceEntry {
        id: id.into(),
        name: id.to_uppercase(),
    }
}

#[test]
fn a_device_without_an_id_is_known_by_its_name() {
    assert_eq!(key_of("", "Built-in Audio"), "Built-in Audio");
    assert_eq!(key_of("{guid}", "Built-in Audio"), "{guid}");
}

#[test]
fn a_wanted_device_is_found_by_id_and_a_missing_one_is_not() {
    let list = [entry("a"), entry("b")];
    assert_eq!(find(&list, "b").map(|d| d.name.as_str()), Some("B"));
    assert!(find(&list, "unplugged").is_none());
}
