// A release build on Windows is a GUI program: without this it is a console program and Windows opens a
// black cmd window beside the app. Debug builds keep the console so `cargo run` still prints its logs.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    use vtt_chat_app_lib::{control, supervisor};
    // Before the supervisor and before any of the app starts: these answer or hand over, then exit.
    let args: Vec<String> = std::env::args().collect();
    match control::parse_args(&args) {
        Some(control::Request::Status) => {
            let status = control::read(&control::default_dir());
            println!("{}", serde_json::to_string(&status).unwrap_or_default());
            return;
        }
        Some(control::Request::Invalid(message)) => {
            eprintln!("{message}");
            std::process::exit(2);
        }
        Some(control::Request::Action(_)) => {
            if !control::read(&control::default_dir()).running {
                eprintln!("VTT Chat is not running.");
                std::process::exit(1);
            }
            // Running: this launch reaches the single-instance plugin, which hands it over.
            vtt_chat_app_lib::run();
            return;
        }
        None => {}
    }
    let flag = |name: &str| std::env::var_os(name).is_some();
    if supervisor::should_supervise(
        flag(supervisor::CHILD_ENV),
        !cfg!(debug_assertions),
        flag(supervisor::FORCE_ENV),
        flag(supervisor::OPT_OUT_ENV),
    ) {
        let code = supervisor::run_supervised();
        if code >= 0 {
            std::process::exit(code);
        }
        // Could not supervise (no executable path): fall through and just run the app.
    }
    vtt_chat_app_lib::run();
}
