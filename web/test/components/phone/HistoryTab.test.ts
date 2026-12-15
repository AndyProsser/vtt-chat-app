// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HistoryTab } from '../../../src/components/phone/HistoryTab.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const posts: string[] = [];
let list: Record<string, unknown>[] = [];
let hits: Record<string, unknown>[] = [];
let host: HTMLDivElement;
let root: Root;

const rec = (id: string, read: boolean) => ({
  id,
  startedAt: 1_700_000_000_000,
  stoppedAt: 1_700_003_600_000,
  status: 'processed',
  summaries: ['session', 'chapter'],
  title: `Session ${id}`,
  read,
});
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

beforeEach(() => {
  posts.length = 0;
  hits = [];
  Element.prototype.scrollIntoView ??= () => undefined;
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
    if (method === 'POST') {
      posts.push(url.replace('/api/campaigns/c1/', ''));
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    if (url.includes('/recordings/search')) return Promise.resolve(json({ hits }));
    if (/\/recordings\/[^/?]+$/.test(url))
      return Promise.resolve(
        json({
          summaries: [
            {
              kind: 'session',
              subject: null,
              visibility: 'members',
              text: 'A dragon tale',
              createdAt: 1,
            },
            {
              kind: 'chapter',
              subject: null,
              visibility: 'members',
              text: 'It says wyvern',
              createdAt: 1,
              title: 'Cellar',
            },
          ],
        }),
      );
    return Promise.resolve(json({ recordings: list }));
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const draw = async () => {
  await act(async () =>
    root.render(createElement(Theme, null, createElement(HistoryTab, { campaignId: 'c1' }))),
  );
  await act(async () => void (await new Promise((r) => setTimeout(r, 30))));
};
const byLabel = (label: string) => host.querySelector(`[aria-label="${label}"]`);
const click = (el: Element | null | undefined) =>
  act(async () => {
    el?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await Promise.resolve();
  });
const cards = () => [...host.querySelectorAll<HTMLElement>('button.phone-card-button')];

describe('unread sessions on the phone', () => {
  it('marks the unread ones, and an older server with no flag shows none', async () => {
    list = [rec('r1', false), rec('r2', true)];
    await draw();
    expect(host.querySelectorAll('[data-unread="true"]')).toHaveLength(1);
    document.body.replaceChildren();
  });

  it('Read all marks only the unread ones read', async () => {
    list = [rec('r1', false), rec('r2', true), rec('r3', false)];
    await draw();
    await click(byLabel('Mark every session as read'));
    expect(posts.sort()).toEqual(['recordings/r1/read', 'recordings/r3/read']);
  });

  it('has Read all as an icon in the heading row, with no words and a tooltip', async () => {
    list = [rec('r1', false)];
    await draw();
    const button = byLabel('Mark every session as read');
    expect(button?.textContent?.trim()).toBe('');
    expect(button?.getAttribute('title')).toBe('Mark every session as read');
    expect(button?.closest('.phone-history-head')?.textContent).toContain('History');
    expect(host.textContent).not.toContain('Read all');
  });

  it('has no Read all when everything is read', async () => {
    list = [rec('r1', true)];
    await draw();
    expect(byLabel('Mark every session as read')).toBeNull();
  });

  it('marks a read session unread again from inside it', async () => {
    list = [rec('r1', true)];
    await draw();
    await click(cards()[0]);
    await act(async () => void (await new Promise((r) => setTimeout(r, 30))));
    await click(byLabel('Mark as unread'));
    expect(posts).toEqual(['recordings/r1/unread']);
  });

  it('reads a session once it has been open five seconds, not before', async () => {
    list = [rec('r1', false)];
    await draw();
    vi.useFakeTimers();
    await click(cards()[0]);
    await act(async () => void vi.advanceTimersByTime(4999));
    expect(posts).toEqual([]);
    await act(async () => void vi.advanceTimersByTime(1));
    expect(posts).toEqual(['recordings/r1/read']);
  });
});

describe('a session row on the phone', () => {
  const lines = (el: Element) =>
    [...el.querySelectorAll('.rt-Text')].map((t) => t.textContent?.trim() ?? '');

  it('reads in three lines like the desktop: title, when and how long, what the tale holds', async () => {
    list = [{ ...rec('r1', true), summaries: ['session', 'chapter', 'chapter', 'character'] }];
    await draw();
    const [title, when, counts] = lines(cards()[0]!);
    expect(title).toBe('Session r1');
    expect(when).toContain('1 h 00 min');
    expect(counts).toBe('2 chapters · 1 hero');
    expect(cards()[0]!.querySelector('.rt-Text')?.className).toContain('rt-r-weight-bold');
  });

  it('pairs them in two lines: title with the pill, when with what the tale holds', async () => {
    list = [{ ...rec('r1', true), summaries: ['session', 'chapter', 'character'] }];
    await draw();
    const [top, bottom] = [...host.querySelectorAll('.phone-session-line')];
    expect(top?.textContent).toContain('Session r1');
    expect(top?.querySelector('.phone-status-pill')?.textContent).toBe('Ready');
    expect(bottom?.textContent).toContain('1 h 00 min');
    expect(bottom?.textContent).toContain('1 chapter · 1 hero');
    expect(host.querySelectorAll('.phone-session-line')).toHaveLength(2);
  });

  it('leaves the second line to the date alone when the tale holds nothing to count', async () => {
    list = [{ ...rec('r1', true), summaries: ['session'] }];
    await draw();
    const [, bottom] = [...host.querySelectorAll('.phone-session-line')];
    expect(bottom?.querySelectorAll('.rt-Text')).toHaveLength(1);
  });

  it('wears the status as a one-word pill on the right', async () => {
    list = [
      rec('r1', true),
      { ...rec('r2', true), status: 'processing', summaries: [] },
      { ...rec('r3', true), status: 'failed', summaries: [] },
    ];
    await draw();
    const pills = [...host.querySelectorAll('.phone-status-pill')].map((p) => p.textContent);
    expect(pills).toEqual(['Ready', 'Processing', 'Failed']);
  });

  it('leaves a session with no title headed by its date, once', async () => {
    list = [{ ...rec('r1', true), title: null, summaries: [] }];
    await draw();
    const [title, when] = lines(cards()[0]!);
    expect(title).toMatch(/Nov/);
    expect(when).toBe('1 h 00 min');
  });

  it('marks an unread session with a highlighted border, and a read one with none', async () => {
    list = [rec('r1', false), rec('r2', true)];
    await draw();
    expect(cards().map((c) => c.dataset.unread)).toEqual(['true', 'false']);
    expect(host.querySelector('.phone-read-dot')).toBeNull();
  });

  it('tells a screen reader which session is unread', async () => {
    list = [rec('r1', false), rec('r2', true)];
    await draw();
    expect(cards()[0]?.textContent).toContain('Unread');
    expect(cards()[1]?.textContent).not.toContain('Unread');
  });

  it('puts the unread count on the Read all button', async () => {
    list = [rec('r1', false), rec('r2', false), rec('r3', true)];
    await draw();
    expect(host.querySelector('.phone-badged .phone-badge')?.textContent).toBe('2');
  });

  it('highlights nothing from an older server that sends no read flag', async () => {
    list = [{ ...rec('r1', true), read: undefined }];
    await draw();
    expect(cards()[0]?.dataset.unread).toBe('false');
  });
});

describe('search on the phone', () => {
  const hit = (extra: Record<string, unknown>) => ({
    recordingId: 'r1',
    source: 'summary',
    kind: 'chapter',
    snippet: 'It says <mark>wyvern</mark>',
    title: 'Session r1',
    startedAt: 1_700_000_000_000,
    tab: 'story',
    ...extra,
  });
  const search = async () => {
    const box = host.querySelector<HTMLInputElement>('input[aria-label="Search the history"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        box,
        'wyvern',
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 600));
    });
  };

  it('names the session, opens on the hit’s tab and marks the match', async () => {
    list = [rec('r1', true)];
    hits = [hit({})];
    await draw();
    await search();
    const result = cards().find((c) => c.textContent?.includes('wyvern'))!;
    expect(result.textContent).toContain('Session r1');
    await click(result);
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
    expect(host.querySelector('[role="tab"][data-state="active"]')?.textContent).toContain(
      'The Story',
    );
    expect(host.querySelector('mark.vtt-hit-mark')?.textContent).toBe('wyvern');
  });

  it('says so when the session is no longer there', async () => {
    list = [rec('r1', true)];
    hits = [hit({ recordingId: 'gone' })];
    await draw();
    await search();
    await click(cards().find((c) => c.textContent?.includes('wyvern')));
    expect(host.textContent).toContain('That session is no longer there.');
  });
});
