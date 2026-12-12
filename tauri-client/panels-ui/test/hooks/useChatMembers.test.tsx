// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useChatMembers } from '../../src/hooks/useChatMembers.js';
import { useTableStore } from '../../src/lib/tableStore.js';
import type { Member, SyncEvent } from '../../src/types/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const snapshot: SyncEvent = {
  t: 'snapshot',
  d: {
    members: [
      { userId: 'dm', displayName: 'Dee', role: 'dm', online: true, inVoice: true, muted: false },
      { userId: 'p1', displayName: 'Pat', role: 'player', online: true, inVoice: true },
    ],
    recentChat: [],
  },
};

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
let renders: number;
let seen: Member[][];
function Probe() {
  renders += 1;
  seen.push(useChatMembers());
  return null;
}

beforeEach(async () => {
  renders = 0;
  seen = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  useTableStore.getState().hydrate({ snapshot, events: [] });
  await act(async () => root.render(<Probe />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const apply = (event: SyncEvent) => act(async () => useTableStore.getState().apply(event));

describe('useChatMembers', () => {
  it('does not redraw the chat when someone mutes, goes away, leaves voice or comes online', async () => {
    await apply({ t: 'audio.update', d: { userId: 'p1', inVoice: true, muted: true } });
    await apply({
      t: 'audio.update',
      d: { userId: 'p1', inVoice: true, muted: true, status: 'away' },
    });
    await apply({ t: 'audio.update', d: { userId: 'dm', inVoice: false, muted: true } });
    await apply({ t: 'presence.update', d: { userId: 'p1', online: false } });
    // the store did change each time (the rail needs it) ...
    expect(useTableStore.getState().members[1]).toMatchObject({ online: false, muted: true });
    // ... but the chat was drawn once, with one list
    expect(renders).toBe(1);
    expect(new Set(seen).size).toBe(1);
  });

  it('gives a new list when a name, role or picture changes', async () => {
    await apply({
      t: 'roster.update',
      d: {
        members: [
          { userId: 'dm', displayName: 'Dee', role: 'dm' },
          { userId: 'p1', displayName: 'Patricia', role: 'player' },
        ],
      },
    });
    expect(renders).toBe(2);
    expect(seen.at(-1)?.[1]?.displayName).toBe('Patricia');
  });
});
