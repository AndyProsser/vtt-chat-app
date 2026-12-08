/** What Rust's "nobody left connected" rules want shown (`src-tauri/src/table_watch.rs`). */
export interface TableNotices {
  warning: {
    reason: 'still-there' | 'quiet-after-stop' | 'alone' | 'quiet' | 'away' | 'dm-hang-up';
    /** When this player goes Offline, in epoch milliseconds. */
    deadlineMs: number;
  } | null;
  offerHangUp: boolean;
  /** The offer follows a recording, which will now be processed. */
  afterRecording: boolean;
  offerResume: boolean;
}
