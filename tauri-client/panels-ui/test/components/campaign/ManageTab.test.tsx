import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/components/settings/JoinRequestsSection.js', () => ({
  JoinRequestsSection: () => <section data-part="join-requests" />,
}));
vi.mock('../../../src/components/campaign/InviteSection.js', () => ({
  InviteSection: () => <section data-part="invite" />,
}));
vi.mock('../../../src/components/campaign/PlayerListSection.js', () => ({
  PlayerListSection: () => <section data-part="hand-over" />,
}));
vi.mock('../../../src/components/campaign/WelcomeSection.js', () => ({
  WelcomeSection: () => <section data-part="welcome" />,
}));
vi.mock('../../../src/components/campaign/LeaveSection.js', () => ({
  LeaveSection: () => <section data-part="leave" />,
}));

import { ManageTab } from '../../../src/components/campaign/ManageTab.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const hosts: HTMLElement[] = [];
afterEach(() => hosts.splice(0).forEach((h) => h.remove()));

async function draw(campaignId: string | null): Promise<string[]> {
  const host = document.createElement('div');
  document.body.append(host);
  hosts.push(host);
  await act(async () => createRoot(host).render(<ManageTab campaignId={campaignId} />));
  return [...host.querySelectorAll('[data-part]')].map((e) => e.getAttribute('data-part') ?? '');
}

describe('the DM’s Manage tab', () => {
  it('shows Join requests, then Invite someone, then the Welcome, then Hand over, and no Leave card', async () => {
    expect(await draw('c1')).toEqual(['join-requests', 'invite', 'welcome', 'hand-over']);
  });

  it('leaves out Join requests when there is no campaign yet', async () => {
    expect(await draw(null)).toEqual(['invite', 'welcome', 'hand-over']);
  });
});
