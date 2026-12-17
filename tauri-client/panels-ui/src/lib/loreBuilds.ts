import type { LoreBuildEntry } from '@vtt-chat-app/shared';

const DAY = 86_400_000;

/** When a build ran, in the reader's own style: "17 Dec, 2:02 pm". */
export const buildWhen = (at: number): string =>
  new Date(at).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

/** The pill on a build's row: where it is, or how much of it is left to review. */
export function buildPill(b: LoreBuildEntry): {
  label: string;
  color: 'amber' | 'red' | 'gray' | 'violet' | 'green';
} {
  if (b.status === 'queued') return { label: 'Waiting', color: 'gray' };
  if (b.status === 'running')
    return { label: b.total > 0 ? `Reading ${b.done}/${b.total}` : 'Reading', color: 'amber' };
  if (b.status === 'failed') return { label: "Didn't finish", color: 'red' };
  return b.waiting > 0
    ? { label: `${b.waiting} to review`, color: 'violet' }
    : { label: 'Reviewed', color: 'green' };
}

/** What an archived file's row says about its end: days left, or that the server keeps it. */
export function archiveNote(deletesAt: number | null, now = Date.now()): string {
  if (deletesAt === null) return 'Kept until you delete it';
  const left = deletesAt - now;
  if (left < DAY) return 'Deleted today';
  const days = Math.ceil(left / DAY);
  return days === 1 ? 'Deleted tomorrow' : `Deleted in ${days} days`;
}
