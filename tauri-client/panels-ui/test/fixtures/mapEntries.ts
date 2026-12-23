import type { GlossaryEntry } from '@vtt-chat-app/shared';

export function entry(id: string, over: Partial<GlossaryEntry> = {}): GlossaryEntry {
  return {
    id,
    term: id,
    kind: 'person',
    aliases: [],
    status: 'approved',
    gist: '',
    source: 'dm',
    visibility: 'dm',
    resolved: false,
    firstSeen: null,
    lastSeen: null,
    timesSeen: 0,
    timesRecalled: 0,
    relations: [],
    pendingGist: null,
    ...over,
  };
}

export const link = (id: string, otherId: string, fact = `${id} fact`) => ({
  id,
  otherId,
  otherName: otherId,
  fact,
  lastSeen: null,
});
