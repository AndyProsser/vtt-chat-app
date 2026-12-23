// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { entry, link } from '../fixtures/mapEntries.js';
import { fakeContext } from '../fixtures/fakeContext.js';

const bridge = vi.hoisted(() => ({
  campaignApi: vi.fn(),
  panelOpen: vi.fn(() => Promise.resolve()),
}));
vi.mock('../../src/lib/tauriBridge.js', () => ({
  ...bridge,
  accountErrorMessage: (e: unknown) => (e as Error).message,
  onSyncEvent: () => Promise.resolve(() => undefined),
}));
vi.mock('../../src/hooks/useRecallState.js', () => ({ useRecallState: () => 'ready' }));

import { MapPanel } from '../../src/components/map/MapPanel.js';
import { peekRecallQuery } from '../../src/lib/recallRequest.js';

const at = (number: number) => ({ recordingId: `r${number}`, number });
const terms = [
  entry('mira', {
    term: 'Mira Thorne',
    gist: 'Runs the assay house.',
    firstSeen: at(2),
    timesSeen: 4,
    relations: [link('r1', 'red', 'Mira lives in Redhill')],
  }),
  entry('red', { term: 'Redhill', kind: 'place', firstSeen: at(1), lastSeen: at(3) }),
];

let root: Root;
let host: HTMLElement;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLCanvasElement.prototype.getContext = (() => fakeContext()) as never;
});
beforeEach(() => {
  localStorage.clear();
  bridge.campaignApi.mockReset().mockResolvedValue({ terms });
  bridge.panelOpen.mockClear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  setHidden(false);
});

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: hidden ? 'hidden' : 'visible',
  });
  document.dispatchEvent(new Event('visibilitychange'));
}
const open = () =>
  act(async () =>
    root.render(
      <Theme>
        <MapPanel />
      </Theme>,
    ),
  );
const byLabel = <T extends HTMLElement>(label: string) =>
  host.querySelector<T>(`[aria-label="${label}"]`)!;
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === text)!;
const card = () => host.querySelector('[aria-label="Entry"]')?.textContent ?? '';
const type = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const find = async (text: string) => {
  const box = byLabel<HTMLInputElement>('Find a name');
  await type(box, text);
  await act(async () => {
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
};

describe('MapPanel', () => {
  it('says so when there is nothing to map', async () => {
    bridge.campaignApi.mockResolvedValue({ terms: [entry('a', { status: 'suggested' })] });
    await open();
    expect(host.textContent).toContain('Nothing to map yet');
    expect(host.querySelector('canvas')).toBeNull();
  });

  it('shows why the glossary could not be read', async () => {
    bridge.campaignApi.mockRejectedValue(new Error('Only the DM can do that.'));
    await open();
    const error = host.querySelector<HTMLElement>('[role="alert"]')!;
    expect(error.textContent).toBe('Only the DM can do that.');
    // The class is made for the message box, which floats it above its parent: here that is off the window.
    expect(error.style.position).toBe('static');
  });

  it('shows the card of what Enter finds', async () => {
    await open();
    await find('mira');
    expect(card()).toContain('Mira Thorne');
    expect(card()).toContain('First heard in session 2 · heard 4 times');
    expect(card()).toContain('Runs the assay house.');
    expect(card()).toContain('Mira lives in Redhill');
  });

  it('drops the card when its kind is hidden', async () => {
    await open();
    await find('mira');
    await act(async () => button('Person').click());
    expect(card()).toBe('');
  });

  it('drops the card before the session that first heard it', async () => {
    await open();
    await find('mira');
    await type(byLabel<HTMLInputElement>('Session'), '1');
    expect(card()).toBe('');
    expect(host.textContent).toContain('Session 1 of 3');
  });

  it('plays a session at a time and stops at the last', async () => {
    await open();
    vi.useFakeTimers();
    await act(async () => byLabel('Play the timeline').click());
    expect(host.textContent).toContain('Session 1 of 3');
    await act(async () => vi.advanceTimersByTime(900));
    expect(host.textContent).toContain('Session 2 of 3');
    await act(async () => vi.advanceTimersByTime(900));
    expect(host.textContent).toContain('Session 3 of 3');
    // Long enough for the layout to settle too: after that neither play nor drawing has anything waiting.
    await act(async () => vi.advanceTimersByTime(20_000));
    expect(vi.getTimerCount()).toBe(0);
    expect(byLabel('Play the timeline')).not.toBeNull();
  });

  it('stops playing when the window is hidden', async () => {
    await open();
    vi.useFakeTimers();
    await act(async () => byLabel('Play the timeline').click());
    await act(async () => setHidden(true));
    await act(async () => vi.advanceTimersByTime(3000));
    expect(host.textContent).toContain('Session 1 of 3');
  });

  it('opens Recall on the entry’s name', async () => {
    await open();
    await find('mira');
    await act(async () => button('Open in Recall').click());
    expect(peekRecallQuery()).toBe('Mira Thorne');
    expect(bridge.panelOpen).toHaveBeenCalledWith('recall');
  });

  it('reads the glossary again when the window is focused', async () => {
    await open();
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(bridge.campaignApi).toHaveBeenCalledTimes(2);
  });
});
