//! Crash recovery: the app restarts itself if it dies.
//!
//! A tray app that is meant to run for a whole session, hidden, must not stay dead after a crash
//! nobody saw (libwebrtc is native code; a segfault takes the process with it). So in release
//! builds `main` runs a tiny **supervisor** process that starts the real app as a child and
//! restarts it when it exits abnormally. A clean exit (the tray's Quit, code 0) ends both. The
//! supervisor only waits on the child, so it costs nothing while the app runs. Saved sign-in resumes
//! on its own at start, so a restart puts the player back in the room.

use std::process::Command;
use std::time::{Duration, Instant};

/// Set on the supervised child so it knows not to supervise again.
pub const CHILD_ENV: &str = "VTT_SUPERVISED_CHILD";
/// Force supervision on (it is on by default only in release builds) or `VTT_NO_SUPERVISE` to opt out.
pub const FORCE_ENV: &str = "VTT_SUPERVISE";
pub const OPT_OUT_ENV: &str = "VTT_NO_SUPERVISE";

/// More than this many crashes within [`WINDOW`] means something is badly wrong: stop restarting
/// rather than loop forever (the tray icon is gone, but a crash loop would be worse).
const MAX_CRASHES: usize = 5;
const WINDOW: Duration = Duration::from_secs(5 * 60);
const MAX_DELAY: Duration = Duration::from_secs(30);

/// Exit code meaning "I have installed an update — start me again", which the supervisor restarts
/// at once and does not count as a crash. (`EX_TEMPFAIL` from sysexits.h.)
pub const RESTART_EXIT_CODE: i32 = 75;

#[derive(Debug, PartialEq, Eq)]
pub enum ExitKind {
    /// Normal quit (the tray's Quit): stop supervising.
    Clean,
    /// An update was installed: restart immediately.
    UpdateRestart,
    /// Anything else, including being killed by a signal.
    Crash,
}

pub fn classify_exit(success: bool, code: Option<i32>) -> ExitKind {
    if success {
        ExitKind::Clean
    } else if code == Some(RESTART_EXIT_CODE) {
        ExitKind::UpdateRestart
    } else {
        ExitKind::Crash
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Next {
    Restart(Duration),
    GiveUp,
}

/// Records a crash at `now` and decides what to do: back off 1 s, 2 s, 4 s … (capped), and give up
/// after [`MAX_CRASHES`] in a [`WINDOW`]. Older crashes age out, so a long-lived app that crashes
/// once a day is restarted promptly every time.
pub fn next_step(history: &mut Vec<Instant>, now: Instant) -> Next {
    history.retain(|t| now.duration_since(*t) < WINDOW);
    history.push(now);
    if history.len() > MAX_CRASHES {
        return Next::GiveUp;
    }
    let exponent = (history.len() - 1) as u32;
    Next::Restart(Duration::from_secs(1u64 << exponent).min(MAX_DELAY))
}

/// Whether this process should supervise instead of running the app.
pub fn should_supervise(is_child: bool, release_build: bool, force: bool, opted_out: bool) -> bool {
    !is_child && !opted_out && (release_build || force)
}

/// Runs the app as a child until it exits cleanly or keeps crashing. Returns the process exit code.
pub fn run_supervised() -> i32 {
    let exe = match std::env::current_exe() {
        Ok(exe) => exe,
        Err(err) => {
            eprintln!("[supervisor] cannot find my own executable ({err}); running unsupervised");
            return -1;
        }
    };
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut crashes = Vec::new();
    loop {
        let status = Command::new(&exe).args(&args).env(CHILD_ENV, "1").status();
        match status {
            Ok(s) => match classify_exit(s.success(), s.code()) {
                ExitKind::Clean => return 0,
                ExitKind::UpdateRestart => {
                    eprintln!("[supervisor] restarting into the updated app");
                    continue;
                }
                ExitKind::Crash => eprintln!("[supervisor] the app exited abnormally ({s})"),
            },
            Err(err) => eprintln!("[supervisor] could not start the app: {err}"),
        }
        match next_step(&mut crashes, Instant::now()) {
            Next::Restart(delay) => {
                eprintln!("[supervisor] restarting in {delay:?}");
                std::thread::sleep(delay);
            }
            Next::GiveUp => {
                eprintln!("[supervisor] too many crashes in a row; giving up");
                return 1;
            }
        }
    }
}

#[cfg(test)]
#[path = "../test/supervisor.rs"]
mod tests;
