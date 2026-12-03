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
afterEach(() => {
  document.body.replaceChildren();
});

async function draw(): Promise<HTMLElement> {
  const { HandoutsPanel } = await import('../../src/components/HandoutsPanel.js');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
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
const titles = (host: HTMLElement) =>
  [...host.querySelectorAll('article.vtt-session b')].map((b) => b.textContent?.trim());

describe('pins and archive', () => {
  it('shows a pinned handout before an unpinned one, though it is older', async () => {
    // The server lists oldest first and the panel reverses it: h1 is the oldest, and pinned.
    handouts = [item('h1', { pinned: true }), item('h2')];
    const host = await draw();
    expect(titles(host)).toEqual(['Handout h1', 'Handout h2']);
  });

  it('pins from the row, for this person only', async () => {
    handouts = [item('h1')];
    const host = await draw();
    await click(host.querySelector('[aria-label="Pin this handout"]'));
    expect(calls).toContainEqual({ path: 'PUT handouts/h1/me', body: { pinned: true } });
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

describe('filters and tags', () => {
  it('gives the Game Master a Hidden filter and a player none', async () => {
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
    await click(host.querySelector('[aria-label="Edit this note"]'));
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
