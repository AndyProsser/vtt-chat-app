// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The DM's welcome screen: the note, the handout, who has had it, and the three actions. */
interface State {
  note: string;
  handout: { id: string; title: string; body: string | null } | null;
  sentTo: number;
  players: number;
}
let state: State;
const calls: { call: string; body: unknown }[] = [];

vi.mock('../../../src/lib/tauriBridge.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/lib/tauriBridge.js')>()),
  campaignApi: vi.fn(async (method: string, path: string, body?: unknown) => {
    if (method === 'GET' && path === 'welcome') return state;
    calls.push({ call: `${method} ${path}`, body });
    if (method === 'PUT' && path === 'welcome')
      return { ...state, note: (body as { note: string }).note };
    if (path === 'welcome/send') return { sentTo: state.players };
    if (path === 'welcome/handout')
      return { handout: { id: 'new', title: 'T' }, sentTo: 0, players: 0 };
    return {};
  }),
  onSyncEvent: vi.fn(async () => () => undefined),
}));

import { WelcomeSection } from '../../../src/components/campaign/WelcomeSection.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  calls.length = 0;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));
const draw = async () => {
  await act(async () =>
    root.render(
      <Theme>
        <WelcomeSection />
      </Theme>,
    ),
  );
  await settle();
};
const byLabel = (label: string) => host.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const click = async (el: Element | null | undefined) => {
  await act(async () => el?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await settle();
};
const typeInto = async (el: HTMLTextAreaElement | HTMLInputElement | null, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set?.call(el, value);
    el?.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

describe('before the first save', () => {
  beforeEach(() => {
    state = { note: '', handout: null, sentTo: 0, players: 3 };
  });

  it('says how many players will receive it, and that nothing is sent while the note is empty', async () => {
    await draw();
    expect(host.textContent).toContain('3 players will receive it');
    expect(host.textContent).toContain('Nothing is sent while the note is empty');
    expect(byLabel('Save and send')).not.toBeNull();
    expect(byLabel('Send again to everyone')).toBeNull();
  });

  it('says so plainly when nobody has joined yet', async () => {
    state = { ...state, players: 0 };
    await draw();
    expect(host.textContent).toContain('Nobody has joined yet');
  });

  it('saves the note, and the button stays off while it is empty', async () => {
    await draw();
    expect(byLabel('Save and send')?.hasAttribute('disabled')).toBe(true);
    await typeInto(host.querySelector('textarea'), 'Welcome, traveller.');
    await click(byLabel('Save and send'));
    expect(calls).toContainEqual({ call: 'PUT welcome', body: { note: 'Welcome, traveller.' } });
  });
});

describe('once there is a welcome', () => {
  beforeEach(() => {
    state = {
      note: 'Welcome!',
      handout: { id: 'h1', title: 'Rules', body: 'Be kind' },
      sentTo: 2,
      players: 3,
    };
  });

  it('shows who has had it and offers to send again', async () => {
    await draw();
    expect(host.textContent).toContain('Sent to 2 of 3 players');
    await click(byLabel('Send again to everyone'));
    expect(calls).toContainEqual({ call: 'POST welcome/send', body: {} });
  });

  it('names the handout, and deleting it asks first', async () => {
    await draw();
    expect(host.textContent).toContain('Rules');
    await click(byLabel('Delete the welcome handout'));
    expect(calls.some((c) => c.call.startsWith('DELETE'))).toBe(false);
    expect(host.textContent).toContain('no longer available');
    await click(byLabel('Yes, delete it'));
    expect(calls).toContainEqual({ call: 'DELETE handouts/h1', body: undefined });
  });

  it('keeping it instead deletes nothing', async () => {
    await draw();
    await click(byLabel('Delete the welcome handout'));
    await click(byLabel('Keep it'));
    expect(calls.some((c) => c.call.startsWith('DELETE'))).toBe(false);
  });
});

describe('writing the handout', () => {
  it('makes it from a title and text, with the note saved separately', async () => {
    state = { note: 'Hi', handout: null, sentTo: 1, players: 1 };
    await draw();
    await click(byLabel('Write the welcome handout'));
    const fields = host.querySelectorAll('input, textarea');
    await typeInto(host.querySelector('input[aria-label="Handout title"]'), 'Rules');
    await typeInto(host.querySelector('textarea[aria-label="Handout text"]'), 'Be kind');
    expect(fields.length).toBeGreaterThan(1);
    await click(byLabel('Make the welcome handout'));
    expect(calls).toContainEqual({
      call: 'POST welcome/handout',
      body: { title: 'Rules', text: 'Be kind' },
    });
  });
});
