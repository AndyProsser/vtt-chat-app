import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/lib/tauriBridge.js', () => ({
  accountErrorMessage: String,
  campaignApi: vi.fn(async () => ({})),
}));

import { GlossaryTab } from '../../../src/components/notes/GlossaryTab.js';
import { campaignApi } from '../../../src/lib/tauriBridge.js';
import type { GlossaryTerm } from '../../../src/types/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.mocked(campaignApi).mockClear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const osric: GlossaryTerm = {
  id: 'g1',
  term: 'Osric Fennwater',
  kind: 'person',
  aliases: ['Osric'],
  status: 'approved',
  gist: 'A bell-ringer with a debt.',
  source: 'session',
  timesSeen: 3,
  lastSeen: { recordingId: 'r', number: 4 },
  relations: [
    { id: 'rel1', otherId: 'g2', otherName: 'Crimson Hand', fact: 'sold them a forged map' },
  ],
  pendingGist: { text: 'Now the harbourmaster.' },
  nameSuggestions: [{ id: 's1', name: 'Osrick Fennwater' }],
};

const show = (terms: GlossaryTerm[], reload = vi.fn()) => {
  act(() =>
    root.render(
      <Theme>
        <GlossaryTab terms={terms} reload={reload} />
      </Theme>,
    ),
  );
  return reload;
};
const button = (label: string) =>
  host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

describe('the glossary screen (0.8.2)', () => {
  it('shows what an entry is, how often it was heard, and what it is linked to', () => {
    show([osric]);
    const text = host.textContent!;
    expect(text).toContain('A bell-ringer with a debt.');
    expect(text).toContain('Heard in 3 sessions, last in session 4');
    expect(text).toContain('Crimson Hand: sold them a forged map');
  });

  it('shows an older server’s plain term without the memory lines', () => {
    show([{ id: 'g', term: 'Skelling', kind: 'place', aliases: [], status: 'approved' }]);
    expect(host.textContent).toContain('Skelling');
    expect(host.textContent).not.toContain('Heard in');
    expect(host.textContent).not.toContain('Suggested updates');
  });

  it('accepts or dismisses a spelling the memory step was unsure of', async () => {
    const reload = show([osric]);
    await act(async () => button('Accept Osrick Fennwater for Osric Fennwater').click());
    expect(campaignApi).toHaveBeenCalledWith('POST', 'gm/glossary/g1/pending', {
      accept: true,
      suggestionId: 's1',
    });
    await act(async () => button('Dismiss Osrick Fennwater for Osric Fennwater').click());
    expect(campaignApi).toHaveBeenLastCalledWith('POST', 'gm/glossary/g1/pending', {
      accept: false,
      suggestionId: 's1',
    });
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('accepts or dismisses a new description, and deletes a wrong link', async () => {
    show([osric]);
    await act(async () => button('Accept the new description of Osric Fennwater').click());
    expect(campaignApi).toHaveBeenLastCalledWith('POST', 'gm/glossary/g1/pending', {
      accept: true,
    });
    await act(async () => button('Dismiss the new description of Osric Fennwater').click());
    expect(campaignApi).toHaveBeenLastCalledWith('POST', 'gm/glossary/g1/pending', {
      accept: false,
    });
    await act(async () => button('Delete the link from Osric Fennwater to Crimson Hand').click());
    expect(campaignApi).toHaveBeenLastCalledWith('DELETE', 'gm/glossary/g1/relations/rel1');
  });
});
