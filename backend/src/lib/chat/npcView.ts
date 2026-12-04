import type { ChatMessage } from '../../types/index.js';

/**
 * An NPC line (`/npc`) is sent by the DM's account but spoken by a character. Everyone who is not a DM sees only the
 * character: the account and the DM's own name are swapped out here, on the server, so they never reach a player's app (hiding
 * them in the app would leave them in its developer tools). One function for every way a line travels (live, replayed after a
 * reconnect, the snapshot a window opens with, and History), so they cannot disagree.
 */

interface LineEvent {
  from: { userId: string; name: string };
  speaker?: string | undefined;
}

/** A `chat.message` event's data, as a viewer may see it. The DM's own view is the original, untouched. */
export function npcEventFor<T extends LineEvent>(event: T, viewerIsDm: boolean): T {
  if (viewerIsDm || !event.speaker) return event;
  return { ...event, from: { userId: '', name: event.speaker } };
}

/** A stored line, as a viewer may see it (History, and the snapshot's recent lines). */
export function npcMessageFor(message: ChatMessage, viewerIsDm: boolean): ChatMessage {
  if (viewerIsDm || !message.speaker) return message;
  return { ...message, senderId: null, senderName: message.speaker };
}
