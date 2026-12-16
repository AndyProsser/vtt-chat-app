// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => [] as { call: string; body: unknown }[]);
vi.mock('../../../src/lib/tauriBridge.js', () => ({
  campaignApi: vi.fn(async (method: string, path: string, body?: unknown) => {
    if (method === 'GET') return { source: {}, text: 'The harber froze.' };
    api.push({ call: `${method} ${path}`, body });
    return {};
  }),
  accountErrorMessage: (e: unknown) => String(e),
}));

import { TranscriptEditor } from '../../../src/components/lore/TranscriptEditor.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>;
let host: HTMLElement;
let saved: number;
beforeEach(async () => {
  api.length = 0;
  saved = 0;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <Theme>
        <TranscriptEditor sourceId="s1" title="Session zero" onSaved={() => void saved++} />
      </Theme>,
    ),
  );
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[aria-label="Read or correct Session zero"]')!.click(),
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const box = () => document.querySelector('textarea')!;
const button = (name: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!;

describe('TranscriptEditor', () => {
  it('shows the transcript', () => {
    expect(box().value).toBe('The harber froze.');
  });

  it('saves a correction as the source’s text', async () => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        box(),
        'The harbour froze.',
      );
      box().dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => button('Save').click());
    expect(api).toEqual([{ call: 'PATCH lore/sources/s1', body: { text: 'The harbour froze.' } }]);
    expect(saved).toBe(1);
  });
});
