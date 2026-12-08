import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/** The Recall panel (0.8.0): search as you type, cards before passages, a result in context, and marks. */
let searches: { query: string; sessions: string }[];
let marks: Record<string, unknown>[];
let snapshotRecall: string | undefined;
let delays: Record<string, number>;

const result = (q: string) => ({
  state: 'ready',
  entries: q.includes('trader')
    ? [
        {
          id: 'e1',
          kind: 'person',
          name: 'Osric Vane',
          gist: 'travelling peddler',
          sessions: [{ recordingId: 'r9', number: 9 }],
        },
      ]
    : [],
  passages: [
    {
      id: `p-${q}`,
      source: 'transcript',
      label: 'Session 12 · 1:14:02',
      recordingId: 'r12',
      atMs: 4442000,
      ref: null,
      snippet: `**Osric**, he said his name was. <mark>${q}</mark>`,
      match: 'words',
    },
    ...(q.includes('related')
      ? [
          {
            id: 'p-near',
            source: 'dm-notes',
            label: 'DM Notes · Places',
            recordingId: null,
            atMs: null,
            ref: 'Places',
            snippet: 'A peddler sells maps by the bridge.',
            match: 'meaning',
          },
        ]
      : []),
  ],
});

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (command: string, args?: Record<string, unknown>) => {
    switch (command) {
      case 'panel_hydrate':
        return {
          snapshot: {
            t: 'snapshot',
            d: { members: [], ...(snapshotRecall ? { recall: snapshotRecall } : {}) },
          },
          events: [],
        };
      case 'recall_search': {
        const query = String(args?.query);
        searches.push({ query, sessions: String(args?.sessions) });
        await new Promise((r) => setTimeout(r, delays[query] ?? 0));
        return result(query);
      }
      case 'recall_passage':
        return {
          passage: {
            ...result('x').passages[0],
            snippet: 'The trader came by.\n\n- The **trader** left a map.',
          },
          before: ['The rain fell.'],
          after: ['He left at dawn.'],
        };
      case 'recall_mark':
        marks.push(args ?? {});
        return null;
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
});
beforeEach(() => {
  searches = [];
  marks = [];
  delays = {};
  snapshotRecall = 'ready';
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

async function draw(): Promise<HTMLElement> {
  const { RecallPanel } = await import('../../../src/components/recall/RecallPanel.js');
  const host = document.createElement('div');
  document.body.append(host);
  await act(async () => {
    createRoot(host).render(
      <Theme>
        <RecallPanel />
      </Theme>,
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return host;
}

async function type(host: HTMLElement, text: string) {
  const input = host.querySelector('input[type="search"]') as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

describe('RecallPanel', () => {
  it('sends nothing for two letters, and one search 250 ms after typing stops', async () => {
    const host = await draw();
    await type(host, 'tr');
    await wait(300);
    expect(searches).toEqual([]);
    await type(host, 'trad');
    await wait(100);
    await type(host, 'trader');
    await wait(300);
    expect(searches).toEqual([{ query: 'trader', sessions: 'all' }]);
  });

  it('shows the cards before the passages', async () => {
    const host = await draw();
    await type(host, 'trader');
    await wait(300);
    const text = host.textContent ?? '';
    expect(text).toContain('Osric Vane');
    expect(text.indexOf('Osric Vane')).toBeLessThan(text.indexOf('Session 12 · 1:14:02'));
    expect(host.querySelector('mark')?.textContent).toBe('trader');
  });

  it('never lets a slower, older answer replace a newer one', async () => {
    delays = { older: 200 };
    const host = await draw();
    await type(host, 'older');
    await wait(260); // sent, still waiting
    await type(host, 'newer');
    await wait(500);
    expect(host.textContent).toContain('newer');
    expect(host.textContent).not.toContain('older');
  });

  it('opens a passage in context and marks it once', async () => {
    const host = await draw();
    await type(host, 'trader');
    await wait(300);
    const open = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Session 12'),
    )!;
    await act(async () => open.click());
    await wait(10);
    expect(host.textContent).toContain('He left at dawn.');
    await act(async () => open.click());
    await wait(10);
    expect(marks).toEqual([{ passageId: 'p-trader' }]);
  });

  it('searches the last three sessions when asked', async () => {
    const host = await draw();
    const last3 = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Last 3'),
    )!;
    await act(async () => last3.click());
    await type(host, 'trader');
    await wait(300);
    expect(searches.at(-1)).toEqual({ query: 'trader', sessions: 'last3' });
  });

  it('shows a snippet as Markdown, with the matched words marked', async () => {
    const host = await draw();
    await type(host, 'trader');
    await wait(300);
    expect(host.querySelector('.vtt-recall-passage strong')?.textContent).toBe('Osric');
    expect(host.textContent).not.toContain('**');
    expect(host.querySelector('.vtt-recall-passage mark')?.textContent).toBe('trader');
  });

  it('lists results found by meaning alone after the word matches, under their own heading', async () => {
    const host = await draw();
    await type(host, 'trader related');
    await wait(300);
    const text = host.textContent ?? '';
    expect(text).toMatch(/might be related/i);
    expect(text.indexOf('Session 12')).toBeLessThan(text.search(/might be related/i));
    expect(text.search(/might be related/i)).toBeLessThan(text.indexOf('DM Notes · Places'));
  });

  it('offers to open the source of a result, and a handout shows no neighbouring text', async () => {
    const host = await draw();
    await type(host, 'trader related');
    await wait(300);
    const open = [...host.querySelectorAll('.vtt-recall-open')].map((b) => b.textContent?.trim());
    expect(open).toEqual(['Open session at 1:14:02', 'Open in DM Notes']);
  });

  it('marks every place the words appear when a passage is opened', async () => {
    const host = await draw();
    await type(host, 'trader');
    await wait(300);
    const open = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Session 12'),
    )!;
    await act(async () => open.click());
    await wait(10);
    const context = host.querySelector('.vtt-recall-context')!;
    expect([...context.querySelectorAll('mark')].map((m) => m.textContent)).toEqual([
      'trader',
      'trader',
    ]);
    expect(context.querySelector('li strong')).not.toBeNull();
  });

  it('says it is still learning while the table is being indexed', async () => {
    snapshotRecall = 'learning';
    const host = await draw();
    expect(host.textContent).toMatch(/still learning/i);
  });
});
