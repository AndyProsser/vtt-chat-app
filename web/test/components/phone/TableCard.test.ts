// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TableCard } from '../../../src/components/phone/TableCard.js';
import type { CampaignItem } from '../../../src/types/phone.js';

/** The phone's table card: the same layout as the desktop, with the session details in an expander (no hover). */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const calls: string[] = [];
let host: HTMLDivElement;
let root: Root;
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const session = {
  session: {
    id: 's1',
    startsAt: Date.now() + 86_400_000,
    durationMinutes: 180,
    title: 'Finale',
    notes: 'Bring the lantern map.',
    cancelledAt: null,
  },
  counts: { yes: 3, late: 1, no: 0 },
  rsvps: [
    { userId: 'dm', status: 'yes' },
    { userId: 'a', status: 'yes' },
    { userId: 'b', status: 'yes' },
    { userId: 'c', status: 'late' },
  ],
  mine: 'yes',
};
const table = (extra: Partial<CampaignItem> = {}): CampaignItem => ({
  id: 'c1',
  name: 'Lanterns of Saltmarrow',
  role: 'player',
  dmName: 'Rowan',
  dmUserId: 'dm',
  playerCount: 4,
  ...extra,
});

beforeEach(() => {
  calls.length = 0;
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
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    if ((init?.method ?? 'GET') === 'GET') return Promise.resolve(json({ sessions: [session] }));
    return Promise.resolve(new Response(null, { status: 204 }));
  });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function draw(t: CampaignItem, current = false, onPick: () => void = () => undefined) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      createElement(Theme, null, createElement(TableCard, { table: t, current, onPick })),
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
}
const click = (el: Element | null) =>
  act(async () => {
    el?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 10));
  });

describe('the card', () => {
  it('shows the name, the player count, the DM and the role', async () => {
    await draw(table());
    expect(host.querySelector('.phone-table-name')?.textContent).toBe('Lanterns of Saltmarrow');
    expect(host.querySelector('.phone-table-count')?.textContent).toContain('4');
    expect(host.querySelector('.phone-table-dm')?.textContent).toContain('Rowan');
    expect(host.querySelector('[aria-label="You are a player here"]')).not.toBeNull();
  });
  it('marks a table you run with the DM role, and shows initials with no picture', async () => {
    await draw(table({ role: 'dm', dmName: 'Andy Prosser' }));
    expect(host.querySelector('[aria-label="You are the DM here"]')).not.toBeNull();
    expect(host.querySelector('.phone-table-dm .phone-table-av')?.textContent).toBe('AP');
  });
  it('shows the current table by styling, not a tick', async () => {
    await draw(table(), true);
    expect(host.querySelector('.phone-table')?.getAttribute('data-current')).toBe('true');
  });
  it('chooses the table when pressed, and not when it is already current', async () => {
    const pick = vi.fn();
    await draw(table(), false, pick);
    await click(host.querySelector('button.phone-table-main'));
    expect(pick).toHaveBeenCalledOnce();
    act(() => root.unmount());
    host.remove();
    const again = vi.fn();
    await draw(table(), true, again);
    await click(host.querySelector('button.phone-table-main'));
    expect(again).not.toHaveBeenCalled();
  });
});

describe('the session', () => {
  it('shows the next session under the card, and answering does not choose the table', async () => {
    const pick = vi.fn();
    await draw(table(), false, pick);
    expect(host.querySelector('.phone-table-when')?.textContent).toContain('Finale');
    await click(host.querySelector('button[aria-label="Running late"]'));
    expect(calls.some((c) => c.startsWith('PUT') && c.includes('/sessions/s1/rsvp'))).toBe(true);
    expect(pick).not.toHaveBeenCalled();
  });
  it('keeps the description folded until the expander is opened, and shows nothing else', async () => {
    await draw(table());
    expect(host.textContent).not.toContain('Bring the lantern map.');
    const expander = host.querySelector('button[aria-expanded]');
    expect(expander?.getAttribute('aria-expanded')).toBe('false');
    await click(expander);
    expect(expander?.getAttribute('aria-expanded')).toBe('true');
    const text = host.textContent ?? '';
    expect(text).toContain('Bring the lantern map.');
    expect(text).not.toContain('Not confirmed');
    expect(text).not.toContain('Declined');
  });
  it('has no expander when the session has no description', async () => {
    session.session.notes = '';
    await draw(table());
    session.session.notes = 'Bring the lantern map.';
    expect(host.querySelector('button[aria-expanded]')).toBeNull();
  });
  it('shows the count of players who answered as a badge on each answer button', async () => {
    await draw(table());
    const badge = (label: string) =>
      host.querySelector(`button[aria-label="${label}"] .phone-badge`)?.textContent;
    expect(badge('Can make it')).toBe('2');
    expect(badge('Running late')).toBe('1');
    expect(badge("Can't make it")).toBeUndefined();
  });
  it('dims the answers you did not give, which still work', async () => {
    await draw(table());
    const dim = (label: string) =>
      host.querySelector(`button[aria-label="${label}"]`)?.getAttribute('data-dim');
    expect(dim('Can make it')).toBeNull();
    expect(dim('Running late')).toBe('true');
    await click(host.querySelector('button[aria-label="Running late"]'));
    expect(calls.some((c) => c.startsWith('PUT'))).toBe(true);
  });
  it('disables the answers at a table you run', async () => {
    await draw(table({ role: 'dm' }));
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('.phone-rsvp button')];
    expect(buttons).toHaveLength(3);
    expect(buttons.every((b) => b.disabled)).toBe(true);
  });
});
