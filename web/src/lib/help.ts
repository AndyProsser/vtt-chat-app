import { guidePath, type GuideId } from '@vtt-chat-app/ui-kit';

export type GuideResult =
  | { state: 'ready'; text: string }
  /** The server has no guides: an older version, or one built without them. */
  | { state: 'missing' }
  | { state: 'failed' };

/** Downloads a guide's Markdown from this server (`/help` is plain files, outside `/api`). */
export async function fetchGuide(id: GuideId): Promise<GuideResult> {
  try {
    const res = await fetch(guidePath(id), { cache: 'no-cache' });
    if (res.status === 404) return { state: 'missing' };
    if (!res.ok) return { state: 'failed' };
    return { state: 'ready', text: await res.text() };
  } catch {
    return { state: 'failed' };
  }
}
