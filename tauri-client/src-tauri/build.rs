fn main() {
    // The frontend is embedded at compile time (`frontendDist` -> `generate_context!`), and Cargo does not watch
    // that directory by itself: build the panels, run `cargo run`, and the previous UI is still linked in, so a
    // CSS or component change looks like it "did not stick". This makes any change under `panels-ui/dist` rebuild
    // the app crate, which is what puts the new UI in the binary.
    println!("cargo:rerun-if-changed=../panels-ui/dist");
    tauri_build::build();
}
