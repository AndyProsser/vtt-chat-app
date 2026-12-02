import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async () => ({ requests: [], allowJoin: true })),
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => undefined) }));

import { JoinRequestsSection } from '../../../src/components/settings/JoinRequestsSection.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const hosts: HTMLElement[] = [];
afterEach(() => hosts.splice(0).forEach((h) => h.remove()));

describe('Join requests', () => {
  it('keeps its heading inside its card, like the other cards', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    hosts.push(host);
    await act(async () =>
      createRoot(host).render(
        <Theme>
          <JoinRequestsSection campaignId="c1" />
        </Theme>,
      ),
    );
    const card = host.querySelector('.vtt-set-card');
    expect(card?.querySelector('.vtt-section-head')?.textContent).toContain('Join requests');
    expect(host.querySelector('.vtt-settings-section > .vtt-section-head')).toBeNull();
  });
});
