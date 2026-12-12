import { useMemo } from 'react';

import { chatMembersKey } from '../lib/chatMembers.js';
import { useTableStore } from '../lib/tableStore.js';
import type { Member } from '../types/index.js';

/**
 * The table's people as the chat needs them: a list that changes only when a name, role or picture does, never on
 * presence or mute (lib/chatMembers.ts). Chat lines and cards are memoised on it, so they redraw only for a real change.
 */
export function useChatMembers(): Member[] {
  const key = useTableStore((s) => chatMembersKey(s.members));
  // Read when the key changes, not on every presence update: the online and mute fields are not used by the chat.
  return useMemo(() => useTableStore.getState().members, [key]);
}
