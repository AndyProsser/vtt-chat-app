/**
 * What a server runs, in `GET /api/version` (protocol 7). The server decides it from its configuration, not from
 * whether a service happens to be healthy: a broken Whisper is a fault to report, not a feature to hide. An app
 * hides a feature the server does not run entirely: no disabled control, no "ask your operator".
 */
export interface ServerFeatures {
  /** The records worker, Recall, Lore Import and memory suggestions. */
  ai: boolean;
  /** Recording and everything built on it (Record, History's tales, storytellers). Never on without `ai`. */
  recording: boolean;
  /** The DM's AI helper (MCP bridge). Off unless the operator turns it on. */
  bridge: boolean;
  /** The players' read-only memory map route. Off by default. */
  playerMap: boolean;
}
