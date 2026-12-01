// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CreateTable } from '../../../src/components/phone/CreateTable.js';
import { JoinWithCode } from '../../../src/components/phone/JoinWithCode.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let reply: () => Response;
const done = vi.fn();

beforeEach(() => {
  done.mockClear();
  vi.stubGlobal('fetch', () => Promise.resolve(reply()));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const show = (el: ReturnType<typeof createElement>) =>
  act(() => root.render(createElement(Theme, null, el)));
const input = () => host.querySelector('input')!;
const type = (value: string) =>
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(input(), value);
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
const submit = async () => {
  await act(async () => {
    host
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
};
const json = (status: number, body: unknown) => () =>
  new Response(JSON.stringify(body), { status });

describe('CreateTable', () => {
  it('cannot send a blank name', () => {
    show(createElement(CreateTable, { onDone: done }));
    expect(host.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
    type('   ');
    expect(host.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
    type('Cellar');
    expect(host.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(false);
  });

  it('hands over the new table’s id and name', async () => {
    reply = json(201, { campaign: { id: 'c9', name: 'Cellar' } });
    show(createElement(CreateTable, { onDone: done }));
    type('Cellar');
    await submit();
    expect(done).toHaveBeenCalledWith('c9', 'Cellar');
  });
});

describe('JoinWithCode', () => {
  it('says a rate limit in words and keeps the typed code', async () => {
    reply = json(429, { error: 'rate_limited', message: 'too many attempts; try again later' });
    show(createElement(JoinWithCode, { onDone: done }));
    type('ABCD');
    await submit();
    expect(host.textContent).toContain('Too many attempts. Wait a few minutes');
    expect(input().value).toBe('ABCD');
    expect(done).not.toHaveBeenCalled();
  });

  it('says a wrong code in words', async () => {
    reply = json(400, { error: 'invite_invalid' });
    show(createElement(JoinWithCode, { onDone: done }));
    type('NOPE');
    await submit();
    expect(host.textContent).toContain('isn’t valid any more');
  });
});
