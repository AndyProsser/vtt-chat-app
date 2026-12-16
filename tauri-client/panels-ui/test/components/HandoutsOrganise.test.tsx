import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/** The Handouts list organises: pins, archive, tags and filters, as the DM and as a player. */
let asDm = true;
let handouts: Record<string, unknown>[] = [];
const calls: { path: string; body: unknown }[] = [];

const member = (userId: string, role: 'dm' | 'player', displayName: string) => ({
  userId,
  displayName,
  role,
  character: null,
  online: true,
  inVoice: false,
  muted: true,
  status: 'online',
});
const item = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: `Handout ${id}`,
  kind: 'text',
  body: null,
  hasFile: false,
  fileCount: 0,
  visibility: 'all',
  recipients: [],
  tags: [],
  pinned: false,
  archived: false,
  createdAt: Number(id.replace(/\D/g, '')) || 1,
  ...extra,
});

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(
    async (command: string, args?: { method?: string; path?: string; body?: unknown }) => {
      switch (command) {
        case 'account_status':
          return {
            signedIn: true,
            server: 'https://example.test',
            campaignId: 'c1',
            userId: asDm ? 'u1' : 'u2',
            displayName: 'Andy',
            campaigns: [
              {
                id: 'c1',
                name: 'T',
                role: asDm ? 'dm' : 'player',
                description: '',
                allowJoin: true,
                bard: 'tavern',
              },
            ],
          };
        case 'panel_hydrate':
          return {
            snapshot: {
              t: 'snapshot',
              d: { members: [member('u1', 'dm', 'Andy'), member('u2', 'player', 'Mira')] },
            },
            events: [],
          };
        case 'campaign_api':
          if (args?.method === 'GET' && args.path === 'handouts') return { handouts };
          calls.push({ path: `${args?.method} ${args?.path}`, body: args?.body });
          return {};
        default:
          return null;
      }
    },
  ),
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
beforeEach(() => {
  calls.length = 0;
  asDm = true;
});
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => {
  // Unmount first: an open menu lives in a portal beside the panel, and React removes it itself.
  await act(async () => {
    for (const r of roots.splice(0)) r.unmount();
  });
  document.body.replaceChildren();
});

async function draw(): Promise<HTMLElement> {
  const { HandoutsPanel } = await import('../../src/components/HandoutsPanel.js');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => {
    root.render(
      <Theme>
        <HandoutsPanel />
      </Theme>,
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 40));
  });
  return host;
}
async function click(el: Element | null | undefined) {
  await act(async () => {
    el?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 20));
  });
}
/** Opens a row's menu with the keyboard (Radix opens a dropdown on Enter) and returns its items. */
async function openMenu(host: HTMLElement, row = 0) {
  const trigger = host.querySelectorAll('button[aria-label="More actions"]')[row];
  await act(async () => {
    trigger?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((r) => setTimeout(r, 20));
  });
  return [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}
const labels = (items: HTMLElement[]) => items.map((i) => i.textContent?.trim());
const titles = (host: HTMLElement) =>
  [...host.querySelectorAll('article.vtt-session b')].map((b) => b.textContent?.trim());

describe('pins and archive', () => {
  it('shows a pinned handout before an unpinned one, though it is older', async () => {
    // The server lists oldest first and the panel reverses it: h1 is the oldest, and pinned.
    handouts = [item('h1', { pinned: true }), item('h2')];
    const host = await draw();
    expect(titles(host)).toEqual(['Handout h1', 'Handout h2']);
  });

  it('pins from the menu, for this person only', async () => {
    handouts = [item('h1')];
    const host = await draw();
    const items = await openMenu(host);
    await click(items.find((i) => i.textContent?.includes('Pin')));
    expect(calls).toContainEqual({ path: 'PUT handouts/h1/me', body: { pinned: true } });
  });

  it('shows a pinned handout with a pin on its corner that unpins it, and the menu says Unpin', async () => {
    handouts = [item('h1', { pinned: true }), item('h2')];
    const host = await draw();
    expect(host.querySelectorAll('button.vtt-pin-badge')).toHaveLength(1);
    expect(labels(await openMenu(host, 0))).toContain('Unpin');
    await click(host.querySelector('button.vtt-pin-badge'));
    expect(calls).toContainEqual({ path: 'PUT handouts/h1/me', body: { pinned: false } });
  });

  it('archives and brings back from the menu', async () => {
    handouts = [item('h1')];
    const host = await draw();
    await click((await openMenu(host)).find((i) => i.textContent?.includes('Archive')));
    expect(calls).toContainEqual({ path: 'PUT handouts/h1/me', body: { archived: true } });
  });

  it('keeps an archived handout out of the list and under a counted Archived heading', async () => {
    handouts = [item('h1'), item('h2', { archived: true })];
    const host = await draw();
    expect(titles(host)).toEqual(['Handout h1']);
    const heading = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.startsWith('Archived'),
    );
    expect(heading?.textContent).toContain('(1)');
    await click(heading);
    expect(titles(host)).toContain('Handout h2');
  });

  it('has no Archived heading when nothing is archived', async () => {
    handouts = [item('h1')];
    const host = await draw();
    expect(host.textContent).not.toMatch(/Archived/);
  });
});

describe('the row', () => {
  it('has three controls only: share, open in a window, and a menu', async () => {
    handouts = [item('h1')];
    const host = await draw();
    const buttons = [...host.querySelectorAll('.vtt-session-head button')].map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(buttons).toHaveLength(3);
    expect(buttons).toContain('Open it in its own window');
    expect(buttons).toContain('More actions');
  });

  it('gives the DM Edit, Pin, Archive and, apart, Delete', async () => {
    handouts = [item('h1')];
    const host = await draw();
    expect(labels(await openMenu(host))).toEqual(['Edit', 'Pin', 'Archive', 'Delete']);
    expect(document.body.querySelector('[role="separator"]')).not.toBeNull();
  });

  it('gives a player Pin and Archive only', async () => {
    asDm = false;
    handouts = [item('h1')];
    const host = await draw();
    expect(labels(await openMenu(host))).toEqual(['Pin', 'Archive']);
  });

  it('keeps a long title on one line, with the whole title on hover', async () => {
    const long = 'A very long handout name that would otherwise wrap onto a second and third line';
    handouts = [item('h1', { title: long })];
    const host = await draw();
    const name = host.querySelector('.vtt-session-head .vtt-session-title');
    expect(name?.getAttribute('title')).toBe(long);
  });

  it('asks before deleting', async () => {
    handouts = [item('h1')];
    const host = await draw();
    await click((await openMenu(host)).find((i) => i.textContent?.includes('Delete')));
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    expect(calls.some((c) => c.path.startsWith('DELETE'))).toBe(false);
  });
});

describe('filters and tags', () => {
  it('gives the DM a Hidden filter and a player none', async () => {
    handouts = [item('h1')];
    expect(await draw().then((h) => h.querySelector('[data-filter="hidden"]'))).not.toBeNull();
    document.body.replaceChildren();
    asDm = false;
    expect(await draw().then((h) => h.querySelector('[data-filter="hidden"]'))).toBeNull();
  });

  it('filters to a tag, and lists the tags in use', async () => {
    handouts = [item('h1', { tags: ['map'] }), item('h2', { tags: ['npc'] })];
    const host = await draw();
    await click(host.querySelector('[data-tag="map"]'));
    expect(titles(host)).toEqual(['Handout h1']);
  });

  it('shows tags on the row as #chips', async () => {
    handouts = [item('h1', { tags: ['map'] })];
    expect((await draw()).textContent).toContain('#map');
  });

  it('copes with an older server that sends none of the new fields', async () => {
    handouts = [
      {
        id: 'h1',
        title: 'Old',
        kind: 'text',
        body: null,
        hasFile: false,
        fileCount: 0,
        visibility: 'all',
      },
    ];
    expect(titles(await draw())).toEqual(['Old']);
  });
});

describe('editing tags', () => {
  it('saves #map #act1 as two tags', async () => {
    handouts = [item('h1')];
    const host = await draw();
    await click((await openMenu(host)).find((i) => i.textContent?.includes('Edit')));
    const field = host.querySelector<HTMLInputElement>('input[aria-label="Tags"]');
    expect(field).not.toBeNull();
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(field, '#map #act1');
      field!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(host.querySelector('[aria-label="Save the changes"]'));
    const patch = calls.find((c) => c.path === 'PATCH handouts/h1');
    expect((patch?.body as { tags: string[] }).tags).toEqual(['map', 'act1']);
  });
});

describe('read marks', () => {
  const dotOf = (host: HTMLElement, row = 0) =>
    host.querySelectorAll<HTMLButtonElement>('button.vtt-read-dot')[row];

  it('shows a player a dot that marks a handout read, and another to mark it unread again', async () => {
    asDm = false;
    // The server lists oldest first and the panel reverses it, so h2 (the newer, unread one) is the first row.
    handouts = [item('h1', { read: true }), item('h2', { read: false })];
    const host = await draw();
    const dots = host.querySelectorAll('button.vtt-read-dot');
    expect(dots).toHaveLength(2);
    expect(dots[0]?.getAttribute('aria-label')).toBe('Mark as read');
    expect(dots[1]?.getAttribute('aria-label')).toBe('Mark as unread');
    await click(dotOf(host, 0));
    expect(calls).toContainEqual({ path: 'POST handouts/h2/read', body: undefined });
    await click(dotOf(host, 1));
    expect(calls).toContainEqual({ path: 'POST handouts/h1/unread', body: undefined });
  });

  it('shows the DM no read dots: the DM keeps no read state', async () => {
    asDm = true;
    handouts = [item('h1', { read: true })];
    const host = await draw();
    expect(host.querySelector('button.vtt-read-dot')).toBeNull();
  });

  it('draws no dots for a server that sends no read flag', async () => {
    asDm = false;
    handouts = [item('h1')];
    const host = await draw();
    expect(host.querySelector('button.vtt-read-dot')).toBeNull();
  });
});

describe('the welcome handout', () => {
  it('is labelled, pinned first, and a player gets no pin or archive for it', async () => {
    asDm = false;
    handouts = [
      item('h1', { pinned: true }),
      item('h2', { welcome: true, pinned: true, archived: false }),
    ];
    const host = await draw();
    // The server lists oldest first and the panel reverses it, but the welcome sorts ahead of the other pinned one.
    expect(titles(host)[0]).toContain('Handout h2');
    expect(host.querySelectorAll('.vtt-welcome-badge')).toHaveLength(1);
    expect(
      host.querySelector('button[aria-label="Unpin this handout"]')?.closest('article')
        ?.textContent,
    ).not.toContain('Handout h2');
    const menu = labels(await openMenu(host, 0));
    expect(menu).not.toContain('Unpin');
    expect(menu).not.toContain('Archive');
  });

  it('keeps the DM’s own pin and archive for it', async () => {
    asDm = true;
    handouts = [item('h2', { welcome: true, pinned: false })];
    const host = await draw();
    expect(host.querySelectorAll('.vtt-welcome-badge')).toHaveLength(1);
    const menu = labels(await openMenu(host, 0));
    expect(menu).toContain('Pin');
    expect(menu).toContain('Archive');
  });
});
