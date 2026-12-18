/** Lore Import in the web app: the calls to the server, and the words the page uses about what comes back. */
import type {
  LoreAnswer,
  LoreArchive,
  LoreBuild,
  LoreBuildEntry,
  LoreOverview,
  LoreReviewItem,
  LoreSource,
} from '@vtt-chat-app/shared';

import { ApiError, request } from '../api.js';

const root = (campaignId: string) => `/api/campaigns/${campaignId}/lore`;

export const loreOverview = (campaignId: string) => request<LoreOverview>('GET', root(campaignId));

export async function addLoreFile(campaignId: string, file: File): Promise<LoreSource> {
  const response = await fetch(
    `${root(campaignId)}/sources?name=${encodeURIComponent(file.name)}`,
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-VTT-Client': 'web', 'Content-Type': 'application/octet-stream' },
      body: file,
    },
  );
  const text = await response.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    // A proxy's own error page is not JSON; the status says enough.
  }
  if (!response.ok)
    throw new ApiError(
      String(data.error ?? 'error'),
      String(data.message ?? `upload failed (${response.status})`),
      response.status,
    );
  return data.source as LoreSource;
}

export const addLorePaste = (campaignId: string, text: string) =>
  request<{ source: LoreSource }>('POST', `${root(campaignId)}/sources`, { body: { text } });

export const readLoreSource = (campaignId: string, id: string) =>
  request<{ source: LoreSource; text: string | null }>('GET', `${root(campaignId)}/sources/${id}`);

export const saveLoreText = (campaignId: string, id: string, text: string) =>
  request('PATCH', `${root(campaignId)}/sources/${id}`, { body: { text } });

export const deleteLoreSource = (campaignId: string, id: string) =>
  request('DELETE', `${root(campaignId)}/sources/${id}`);

export const loreArchive = (campaignId: string) =>
  request<LoreArchive>('GET', `${root(campaignId)}/archive`);

/** Cancels a build that is running, or deletes a finished one with the suggestions still waiting from it. */
export const deleteLoreBuild = (campaignId: string, id: string) =>
  request('DELETE', `${root(campaignId)}/builds/${id}`);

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

export const restoreLoreSource = (campaignId: string, id: string) =>
  request('POST', `${root(campaignId)}/sources/${id}/restore`);

export const moveLoreToNotes = (campaignId: string, id: string) =>
  request('POST', `${root(campaignId)}/sources/${id}/to-notes`);

/** What an archived source's row says about its end: days left, or that the server keeps it. */
export function archiveNote(deletesAt: number | null, now = Date.now()): string {
  if (deletesAt === null) return 'Kept until you delete it';
  const left = deletesAt - now;
  if (left < 86_400_000) return 'Deleted today';
  const days = Math.ceil(left / 86_400_000);
  return days === 1 ? 'Deleted tomorrow' : `Deleted in ${days} days`;
}

export const retryLoreSource = (campaignId: string, id: string) =>
  request('POST', `${root(campaignId)}/sources/${id}/read`);

export const startLoreBuild = (campaignId: string) => request('POST', `${root(campaignId)}/build`);

export const loreReviewItems = (campaignId: string) =>
  request<{ items: LoreReviewItem[] }>('GET', `${root(campaignId)}/review`).then((r) => r.items);

export const answerLore = (campaignId: string, itemId: string, answer: LoreAnswer) =>
  request('POST', `${root(campaignId)}/review/${itemId}`, { body: answer });

/** Whether this server does Lore Import at all. */
export const serverHasAi = () =>
  request<{ features?: { ai?: boolean } }>('GET', '/api/version').then(
    (v) => v.features?.ai === true,
    () => false,
  );

/** What to record in, best first: Opus is the smallest, and MP4 is what Safari has always had. */
const RECORDING_TYPES = [
  'audio/webm;codecs=opus',
  'audio/mp4',
  'audio/webm',
  'audio/ogg;codecs=opus',
];

export const pickMimeType = (supported: (type: string) => boolean): string | undefined =>
  RECORDING_TYPES.find(supported);

export function extensionFor(mime: string): string {
  if (mime.startsWith('audio/mp4')) return 'm4a';
  if (mime.startsWith('audio/ogg')) return 'ogg';
  return 'webm';
}

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/** A recording names itself by when it was made. The time has a dot: a colon is not a file name on Windows. */
export function recordingName(at: Date, mime: string): string {
  const time = `${at.getHours()}.${String(at.getMinutes()).padStart(2, '0')}`;
  return `Voice note, ${at.getDate()} ${MONTHS[at.getMonth()]} ${time}.${extensionFor(mime)}`;
}

const buildable = (s: LoreSource) =>
  s.status === 'ready' || (s.kind === 'image' && s.status === 'no-text');

export function sourceState(s: LoreSource): {
  label: string;
  color: 'amber' | 'red' | 'gray' | 'violet' | 'green';
} {
  if (s.status === 'reading')
    return { label: s.kind === 'audio' ? 'Transcribing' : 'Reading', color: 'amber' };
  if (s.status === 'failed') return { label: "Couldn't be read", color: 'red' };
  if (!buildable(s)) return { label: 'No text found', color: 'gray' };
  return s.built ? { label: 'Transmuted', color: 'green' } : { label: 'New', color: 'violet' };
}

export function buildLabel(
  sources: readonly LoreSource[],
  build: LoreBuild | null,
): { label: string; enabled: boolean } {
  if (build?.status === 'queued' || build?.status === 'running')
    return {
      label: build.total > 0 ? `Transmuting, ${build.done} of ${build.total}…` : 'Transmuting…',
      enabled: false,
    };
  const fresh = sources.filter((s) => buildable(s) && !s.built).length;
  if (fresh === 0) return { label: 'Nothing new to transmute', enabled: false };
  return { label: `Transmute ${fresh} new source${fresh === 1 ? '' : 's'}`, enabled: true };
}
