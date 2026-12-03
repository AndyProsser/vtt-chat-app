import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

/** The table switcher in the top bar. */
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (command: string) => {
    switch (command) {
      case 'account_status':
        return {
          signedIn: true,
          server: 'https://example.test',
          campaignId: 'c1',
          userId: 'u1',
          displayName: 'Andy',
          canCreateCampaign: true,
          campaigns: [
            {
              id: 'c1',
              name: 'The Adventurers',
              role: 'dm',
              description: '',
              allowJoin: true,
              bard: 'tavern',
            },
          ],
        };
      case 'panel_hydrate':
        return { snapshot: { t: 'snapshot', d: { members: [] } }, events: [] };
      case 'campaign_api':
      case 'table_api':
        return { sessions: [] };
      default:
        return null;
    }
  }),
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => undefined) }));

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { ResizeObserver: Observer, IntersectionObserver: Observer });
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => {
  await act(async () => {
    for (const r of roots.splice(0)) r.unmount();
  });
  document.body.replaceChildren();
});

describe('opening the switcher', () => {
  it('does not pop a tooltip open over its first button: tips are for hovering', async () => {
    const { CampaignSwitcher } = await import('../../src/components/CampaignSwitcher.js');
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => {
      root.render(
        <Theme>
          <CampaignSwitcher />
        </Theme>,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    await act(async () => {
      host
        .querySelector('button')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 120));
    });
    expect(document.body.querySelector('.vtt-switch-head')).not.toBeNull();
    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
  });
});
