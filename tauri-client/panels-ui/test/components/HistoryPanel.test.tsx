import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/** The History panel: unread sessions, Read all, Mark unread, the 5-second read, and search that opens at the match. */
const calls: string[] = [];
let recordings: Record<string, unknown>[] = [];
let hits: Record<string, unknown>[] = [];

const rec = (id: string, read: boolean) => ({
  id,
  startedAt: 1_700_000_000_000,
  stoppedAt: 1_700_003_600_000,
  status: 'processed',
  summaries: ['session', 'chapter'],
  title: `Session ${id}`,
  read,
});

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (command: string, args?: { method?: string; path?: string }) => {
    switch (command) {
      case 'account_status':
        return {
          signedIn: true,
          server: 'https://example.test',
          campaignId: 'c1',
          userId: 'u2',
          displayName: 'Mira',
          campaigns: [
            {
              id: 'c1',
              name: 'T',
              role: 'player',
              description: '',
              allowJoin: true,
              bard: 'tavern',
            },
          ],
        };
      case 'panel_hydrate':
        return { snapshot: { t: 'snapshot', d: { members: [] } }, events: [] };
      case 'records_search':
        return { hits };
      case 'campaign_api': {
        const key = `${args?.method} ${args?.path}`;
        if (key === 'GET recordings') return { recordings };
        if (key.startsWith('GET recordings/'))
          return {
            summaries: [
              {
                kind: 'session',
                subject: null,
                visibility: 'members',
                text: 'The tale of a dragon',
                createdAt: 1,
              },
              {
                kind: 'chapter',
                subject: null,
                visibility: 'members',
                text: 'Chapter says wyvern',
                createdAt: 1,
                title: 'Cellar',
              },
            ],
          };
        calls.push(key);
        return {};
      }
      default:
        return null;
    }
  }),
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
  Element.prototype.scrollIntoView ??= () => undefined;
});
beforeEach(() => {
  calls.length = 0;
  hits = [];
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

async function draw(): Promise<HTMLElement> {
  const { HistoryPanel } = await import('../../src/components/HistoryPanel.js');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <Theme>
        <HistoryPanel />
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
    await Promise.resolve();
  });
}
const byLabel = (host: HTMLElement, label: string) => host.querySelector(`[aria-label="${label}"]`);

describe('unread sessions', () => {
  it('marks the unread sessions and not the read ones', async () => {
    recordings = [rec('r1', false), rec('r2', true), rec('r3', false)];
    const host = await draw();
    expect(host.querySelectorAll('button.vtt-read-dot[aria-label="Mark as read"]')).toHaveLength(2);
    expect(host.querySelectorAll('button.vtt-read-dot[aria-label="Mark as unread"]')).toHaveLength(
      1,
    );
  });

  it('the dot marks a session read when it is filled, and unread when it is hollow', async () => {
    recordings = [rec('r1', false), rec('r2', true)];
    const host = await draw();
    await click(byLabel(host, 'Mark as read'));
    await click(byLabel(host, 'Mark as unread'));
    expect(calls.sort()).toEqual(['POST recordings/r1/read', 'POST recordings/r2/unread']);
  });

  it('shows no marker and no Read all from an older server that sends no read flag', async () => {
    recordings = [{ ...rec('r1', false), read: undefined }];
    const host = await draw();
    expect(host.querySelectorAll('button.vtt-read-dot')).toHaveLength(0);
    expect(byLabel(host, 'Mark every session as read')).toBeNull();
  });

  it('Read all marks every unread session read, and only those', async () => {
    recordings = [rec('r1', false), rec('r2', true), rec('r3', false)];
    const host = await draw();
    await click(byLabel(host, 'Mark every session as read'));
    expect(calls.sort()).toEqual(['POST recordings/r1/read', 'POST recordings/r3/read']);
  });

  it('has no Read all when everything is read', async () => {
    recordings = [rec('r1', true)];
    expect(byLabel(await draw(), 'Mark every session as read')).toBeNull();
  });

  it('has Read all as an icon only, with a tooltip', async () => {
    recordings = [rec('r1', false)];
    const host = await draw();
    const button = byLabel(host, 'Mark every session as read');
    // Only the unread count shows beside the icon: no words.
    expect(button?.textContent?.trim()).toMatch(/^\d*$/);
    expect(host.textContent).not.toContain('Read all');
  });
});

describe('a session row (the same three lines as the phone)', () => {
  const lines = (host: HTMLElement) =>
    [...host.querySelectorAll('.vtt-char-text > *')].map((e) => e.textContent?.trim() ?? '');

  it('leads with the title, then when and how long, then what the tale holds', async () => {
    recordings = [
      {
        ...rec('r1', true),
        title: 'Blood in the Wheat',
        summaries: ['session', 'chapter', 'character'],
      },
    ];
    const host = await draw();
    const [title, when, counts] = lines(host);
    expect(title).toBe('Blood in the Wheat');
    expect(when).toContain('1 h 00 min');
    expect(counts).toBe('1 chapter · 1 hero');
  });

  it('wears the status as a coloured one-word pill', async () => {
    recordings = [
      rec('r1', true),
      { ...rec('r2', true), status: 'processing', summaries: [] },
      { ...rec('r3', true), status: 'failed', summaries: [] },
    ];
    const host = await draw();
    const pills = [...host.querySelectorAll('.vtt-status-pill')];
    expect(pills.map((p) => p.textContent)).toEqual(['Ready', 'Processing', 'Failed']);
    expect(pills.map((p) => p.className.split(' ')[1])).toEqual([
      'vtt-status-green',
      'vtt-status-amber',
      'vtt-status-red',
    ]);
  });

  it('puts the unread count on Read all', async () => {
    recordings = [rec('r1', false), rec('r2', false), rec('r3', true)];
    const host = await draw();
    expect(byLabel(host, 'Mark every session as read')?.textContent).toContain('2');
  });
});

describe('the five seconds', () => {
  it('reads a session that stays open five seconds, and not one closed after four', async () => {
    recordings = [rec('r1', false), rec('r2', false)];
    const host = await draw();
    vi.useFakeTimers();
    const heads = () => host.querySelectorAll<HTMLElement>('button.vtt-char-head');
    await click(heads()[0]);
    await act(async () => void vi.advanceTimersByTime(4000));
    await click(heads()[0]); // closed again at four seconds
    await act(async () => void vi.advanceTimersByTime(10000));
    expect(calls).toEqual([]);
    await click(heads()[1]);
    await act(async () => void vi.advanceTimersByTime(5000));
    expect(calls).toEqual(['POST recordings/r2/read']);
  });
});

describe('search that opens at the match', () => {
  const hit = (extra: Record<string, unknown>) => ({
    recordingId: 'r1',
    source: 'summary',
    kind: 'chapter',
    snippet: 'Chapter says <mark>wyvern</mark>',
    title: 'Session r1',
    startedAt: 1_700_000_000_000,
    tab: 'story',
    ...extra,
  });
  async function search(host: HTMLElement) {
    const box = host.querySelector<HTMLInputElement>('input[aria-label="Search the history"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        box,
        'wyvern',
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 500));
    });
  }

  it('names the session and opens it on the tab the hit belongs to, with the match marked', async () => {
    recordings = [rec('r1', true)];
    hits = [hit({})];
    const host = await draw();
    await search(host);
    const result = host.querySelector<HTMLElement>('button.vtt-hit')!;
    expect(result.textContent).toContain('Session r1');
    await click(result);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    const tab = host.querySelector('[role="tab"][data-state="active"]');
    expect(tab?.textContent).toContain('The Story');
    expect(host.querySelector('mark.vtt-hit-mark')?.textContent).toBe('wyvern');
  });

  it('draws the snippet as Markdown, with the match marked', async () => {
    recordings = [rec('r1', true)];
    hits = [hit({ snippet: '**Where things stand**: the <mark>wyvern</mark> sleeps' })];
    const host = await draw();
    await search(host);
    const result = host.querySelector('button.vtt-hit')!;
    expect(result.querySelector('strong')?.textContent).toBe('Where things stand');
    expect(result.textContent).not.toContain('**');
    expect(result.querySelector('mark')?.textContent).toBe('wyvern');
  });

  it('does not show a stray marker where the snippet was cut in the middle of bold text', async () => {
    recordings = [rec('r1', true)];
    hits = [hit({ snippet: 'stands**: the <mark>wyvern</mark> sleeps and **wakes' })];
    const host = await draw();
    await search(host);
    expect(host.querySelector('button.vtt-hit')?.textContent).not.toContain('**');
  });

  it('never searches the transcript, even for a DM with dev builds', async () => {
    recordings = [rec('r1', true)];
    hits = [
      hit({}),
      {
        recordingId: 'r1',
        source: 'transcript',
        speakerName: 'Andy',
        atMs: 5,
        snippet: '<mark>wyvern</mark> said',
      },
      {
        recordingId: 'r1',
        source: 'chat',
        speakerName: 'Andy',
        atMs: 6,
        snippet: '<mark>wyvern</mark> typed',
      },
    ];
    const host = await draw();
    await search(host);
    expect(host.querySelectorAll('button.vtt-hit')).toHaveLength(1);
    expect(
      host.querySelector('input[aria-label="Search the history"]')?.getAttribute('placeholder'),
    ).toBe('Search the tales…');
  });

  it('says so, and does not throw, when the session is no longer there', async () => {
    recordings = [rec('r1', true)];
    hits = [hit({ recordingId: 'gone' })];
    const host = await draw();
    await search(host);
    await click(host.querySelector('button.vtt-hit'));
    expect(host.textContent).toContain('That session is no longer there.');
  });
});

describe('the unread count', () => {
  async function probe() {
    const { useUnreadSessions } = await import('../../src/hooks/useUnreadSessions.js');
    function Probe() {
      return <span data-testid="n">{useUnreadSessions()}</span>;
    }
    const host = document.createElement('div');
    document.body.append(host);
    await act(async () => {
      createRoot(host).render(
        <Theme>
          <Probe />
        </Theme>,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    return host;
  }
  const shown = (host: HTMLElement) => host.querySelector('[data-testid="n"]')?.textContent;

  it('counts the unread sessions for the History icon', async () => {
    recordings = [rec('r1', false), rec('r2', true), rec('r3', false)];
    expect(shown(await probe())).toBe('2');
  });

  it('looks again when the window is focused, for sessions read on the phone meanwhile', async () => {
    recordings = [rec('r1', false), rec('r2', false)];
    const host = await probe();
    expect(shown(host)).toBe('2');
    recordings = [rec('r1', true), rec('r2', false)];
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(shown(host)).toBe('1');
  });
});
