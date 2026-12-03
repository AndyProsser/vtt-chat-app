import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Handout, Member } from '../../src/types/index.js';

const calls: { path: string; body: unknown }[] = [];
let failNext = false;
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(
    async (command: string, args?: { method?: string; path?: string; body?: unknown }) => {
      if (command !== 'campaign_api') return null;
      calls.push({ path: `${args?.method} ${args?.path}`, body: args?.body });
      if (failNext) {
        failNext = false;
        throw new Error('not_found');
      }
      return {};
    },
  ),
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => undefined) }));

const member = (userId: string, name: string): Member => ({
  userId,
  displayName: name,
  role: 'player',
  character: null,
  online: true,
  inVoice: false,
  muted: false,
  status: 'online',
});
const mira = member('u2', 'Mira');
const tom = member('u3', 'Tom');
const handout = (extra: Partial<Handout> = {}): Handout => ({
  id: 'h1',
  title: 'Map',
  kind: 'text',
  body: null,
  hasFile: false,
  fileCount: 0,
  visibility: 'dm',
  recipients: [],
  ...extra,
});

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
});
const mounted: HTMLElement[] = [];
afterEach(() => {
  for (const el of mounted.splice(0)) el.remove();
  document.body.innerHTML = '';
});

async function draw(props: {
  handout: Handout;
  isDm: boolean;
  players?: Member[];
  onError?: (m: string) => void;
  onChanged?: () => void;
}) {
  const { ShareButton } = await import('../../src/components/ShareButton.js');
  const host = document.createElement('div');
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <Theme>
        <ShareButton
          handout={props.handout}
          players={props.players ?? [mira, tom]}
          isDm={props.isDm}
          onChanged={props.onChanged ?? (() => undefined)}
          onError={props.onError ?? (() => undefined)}
        />
      </Theme>,
    );
  });
  return host;
}
const share = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('button[data-share]');
async function click(el: Element | null) {
  await act(async () => {
    el?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 10));
  });
}
async function rightClick(el: Element | null) {
  await act(async () => {
    el?.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }),
    );
    await new Promise((r) => setTimeout(r, 20));
  });
}
const menuItems = () => [...document.body.querySelectorAll('[role^="menuitem"]')];
const itemFor = (text: string) => menuItems().find((i) => i.textContent?.includes(text)) ?? null;

describe('the DM', () => {
  it('shares with the party on left-click of a hidden handout', async () => {
    const host = await draw({ handout: handout(), isDm: true });
    await click(share(host));
    expect(calls).toEqual([{ path: 'POST handouts/h1/show', body: { to: 'all' } }]);
  });

  it('does nothing on left-click of a handout already shared with the party', async () => {
    const host = await draw({ handout: handout({ visibility: 'all' }), isDm: true });
    await click(share(host));
    expect(calls).toEqual([]);
  });

  it('right-click lists the players with a tick on those who have it', async () => {
    const host = await draw({
      handout: handout({ visibility: 'some', recipients: ['u2'] }),
      isDm: true,
    });
    await rightClick(share(host));
    expect(itemFor('Mira')?.getAttribute('aria-checked')).toBe('true');
    expect(itemFor('Tom')?.getAttribute('aria-checked')).toBe('false');
  });

  it('ticking another player sends the old recipients plus the new one', async () => {
    const host = await draw({
      handout: handout({ visibility: 'some', recipients: ['u2'] }),
      isDm: true,
    });
    await rightClick(share(host));
    await click(itemFor('Tom'));
    expect(calls).toEqual([{ path: 'POST handouts/h1/show', body: { to: ['u2', 'u3'] } }]);
  });

  it('unticking the only recipient hides the handout', async () => {
    const host = await draw({
      handout: handout({ visibility: 'some', recipients: ['u2'] }),
      isDm: true,
    });
    await rightClick(share(host));
    await click(itemFor('Mira'));
    expect(calls).toEqual([{ path: 'POST handouts/h1/hide', body: {} }]);
  });

  it('"Hide handout" hides it, and is disabled on a hidden one', async () => {
    const host = await draw({ handout: handout({ visibility: 'all' }), isDm: true });
    await rightClick(share(host));
    await click(itemFor('Hide handout'));
    expect(calls).toEqual([{ path: 'POST handouts/h1/hide', body: {} }]);
    document.body.innerHTML = '';
    const hidden = await draw({ handout: handout(), isDm: true });
    await rightClick(share(hidden));
    expect(itemFor('Hide handout')?.getAttribute('aria-disabled')).toBe('true');
  });

  it('says "No players yet" when nobody else is at the table, and Hide still shows', async () => {
    const host = await draw({ handout: handout({ visibility: 'all' }), isDm: true, players: [] });
    await rightClick(share(host));
    expect(itemFor('No players yet')).not.toBeNull();
    expect(itemFor('Hide handout')).not.toBeNull();
  });

  it('shows a handout nobody has with the crossed-out eye, the same as Hide handout', async () => {
    const host = await draw({ handout: handout(), isDm: true });
    expect(share(host)?.querySelector('svg')?.getAttribute('class')).toContain('lucide-eye-off');
  });

  it('names who has it in the tooltip and shows the state on the button', async () => {
    const host = await draw({
      handout: handout({ visibility: 'some', recipients: ['u2', 'u3'] }),
      isDm: true,
    });
    expect(share(host)?.dataset.share).toBe('some');
    expect(share(host)?.getAttribute('aria-label')).toMatch(/Shared with Mira, Tom/);
  });
});

describe('a player', () => {
  it('has no button on a party handout or a draft', async () => {
    expect(share(await draw({ handout: handout({ visibility: 'all' }), isDm: false }))).toBeNull();
    expect(share(await draw({ handout: handout(), isDm: false }))).toBeNull();
  });

  it('passes a privately shown handout to the party on left-click', async () => {
    const host = await draw({ handout: handout({ visibility: 'some' }), isDm: false });
    await click(share(host));
    expect(calls).toEqual([{ path: 'POST handouts/h1/share-party', body: {} }]);
  });

  it('has no player picker', async () => {
    const host = await draw({ handout: handout({ visibility: 'some' }), isDm: false });
    await rightClick(share(host));
    expect(menuItems()).toEqual([]);
  });

  it('is told plainly, and the list refreshes, when the handout is no longer theirs', async () => {
    const onError = vi.fn();
    const onChanged = vi.fn();
    const host = await draw({
      handout: handout({ visibility: 'some' }),
      isDm: false,
      onError,
      onChanged,
    });
    failNext = true;
    await click(share(host));
    expect(onError).toHaveBeenCalledWith('That handout is no longer shared with you.');
    expect(onChanged).toHaveBeenCalled();
  });
});
