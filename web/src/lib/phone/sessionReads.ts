/**
 * Read and unread sessions. The server keeps a mark per person (so the phone and desktop agree); the list says
 * `read` for each session. (This is the phone's copy of `tauri-client/panels-ui/src/lib/sessionReads.ts`; keep the two in step.)
 */

/** How many sessions are unread. A server that sends no `read` flag (older than 0.7) gives no count. */
export function unreadCount(items: readonly { read?: boolean }[]): number {
  return items.filter((i) => i.read === false).length;
}
