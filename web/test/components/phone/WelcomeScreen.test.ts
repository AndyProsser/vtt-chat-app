// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WelcomeScreen } from '../../../src/components/phone/WelcomeScreen.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface State {
  note: string;
  handout: { id: string; title: string; body: string | null } | null;
  sentTo: number;
  players: number;
}
let state: State;
const calls: { call: string; body: unknown }[] = [];
let host: HTMLDivElement;
let root: Root;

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
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const path = url.replace('/api/campaigns/c1/', '');
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (method === 'GET')
      return Promise.resolve(new Response(JSON.stringify(state), { status: 200 }));
    calls.push({ call: `${method} ${path}`, body });
    if (method === 'PUT')
      return Promise.resolve(
        new Response(JSON.stringify({ ...state, note: body.note }), { status: 200 }),
      );
    if (path === 'welcome/send')
      return Promise.resolve(new Response(JSON.stringify({ sentTo: 3 }), { status: 200 }));
    if (path === 'welcome/handout')
      return Promise.resolve(
        new Response(JSON.stringify({ handout: {}, sentTo: 0, players: 0 }), { status: 201 }),
      );
    return Promise.resolve(new Response(null, { status: 204 }));
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));
const draw = async () => {
  await act(async () =>
    root.render(createElement(Theme, null, createElement(WelcomeScreen, { campaignId: 'c1' }))),
  );
  await settle();
};
const byLabel = (label: string) => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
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

describe('the welcome screen on the phone', () => {
  it('before the first save says how many will receive it, and that nothing is sent while it is empty', async () => {
    state = { note: '', handout: null, sentTo: 0, players: 3 };
    await draw();
    expect(host.textContent).toContain('3 players will receive it');
    expect(host.textContent).toContain('Nothing is sent while the note is empty');
    expect(byLabel('Save and send')).not.toBeNull();
    expect(byLabel('Send again to everyone')).toBeNull();
    await typeInto(host.querySelector('textarea[aria-label="The welcome note"]'), 'Hello there');
    await click(byLabel('Save and send'));
    expect(calls).toContainEqual({ call: 'PUT welcome', body: { note: 'Hello there' } });
  });

  it('afterwards shows who has had it, and sends again on request', async () => {
    state = { note: 'Hi', handout: { id: 'h1', title: 'Rules', body: 'x' }, sentTo: 2, players: 3 };
    await draw();
    expect(host.textContent).toContain('Sent to 2 of 3 players');
    expect(host.textContent).toContain('Rules');
    await click(byLabel('Send again to everyone'));
    expect(calls).toContainEqual({ call: 'POST welcome/send', body: {} });
  });

  it('asks before deleting the handout', async () => {
    state = { note: 'Hi', handout: { id: 'h1', title: 'Rules', body: 'x' }, sentTo: 1, players: 1 };
    await draw();
    await click(byLabel('Delete the welcome handout'));
    expect(calls.some((c) => c.call.startsWith('DELETE'))).toBe(false);
    expect(host.textContent).toContain('no longer available');
    await click(byLabel('Yes, delete it'));
    expect(calls).toContainEqual({ call: 'DELETE handouts/h1', body: undefined });
  });
});
