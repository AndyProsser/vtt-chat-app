import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/hooks/useCampaignQuery.js', () => ({
  useCampaignQuery: (path: string) => ({ data: null, error: `No ${path}`, reload: () => {} }),
}));
vi.mock('../../../src/hooks/useAccount.js', () => ({
  useAccount: () => ({ status: { userId: 'u1', campaignId: 'c1' } }),
}));
vi.mock('../../../src/hooks/useTableFeed.js', () => ({ useTableFeed: () => {} }));
vi.mock('../../../src/hooks/useJoinFeed.js', () => ({ useJoinFeed: () => {} }));
vi.mock('../../../src/hooks/useScrollEdges.js', () => ({
  useScrollEdges: () => ({ ref: null, left: false, right: false, scrollBy: () => {} }),
}));
vi.mock('../../../src/lib/tableModel.js', async (original) => ({
  ...(await original<object>()),
  isDm: () => true,
}));
vi.mock('../../../src/lib/notesRequest.js', () => ({
  notesRequestWaiting: () => false,
  watchNotesRequests: () => () => {},
}));
vi.mock('../../../src/components/campaign/GeneralSection.js', () => ({
  GeneralSection: () => null,
}));
vi.mock('../../../src/components/HeaderActions.js', () => ({ HeaderActions: () => null }));

import { CampaignPanel } from '../../../src/components/campaign/CampaignPanel.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLElement;
afterEach(() => {
  act(() => root?.unmount());
  host.remove();
});

async function openTab(label: string): Promise<HTMLElement | null> {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<CampaignPanel />));
  const trigger = [...host.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) =>
    t.textContent?.startsWith(label),
  )!;
  await act(async () => {
    trigger.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  });
  return host.querySelector<HTMLElement>('[role="alert"]');
}

describe('the campaign window’s load errors', () => {
  it.each([
    ['Notes', 'No gm/notes'],
    ['Glossary', 'No gm/glossary'],
  ])('shows the %s error in the page, announced', async (label, message) => {
    const alert = await openTab(label);
    expect(alert?.textContent).toBe(message);
    // The class is placed for the message box; here it must sit in the flow.
    expect(alert?.style.position).toBe('static');
  });
});
