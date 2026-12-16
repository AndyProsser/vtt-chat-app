// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WhisperHandoutCard } from '../../../src/components/phone/WhisperHandoutCard.js';
import { usePhoneStore } from '../../../src/lib/phone/phoneStore.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const card = {
  handoutId: 'h1',
  title: 'Rules',
  kind: 'text' as const,
  excerpt: 'Be kind to the dragon.',
};
let gone = false;
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  gone = false;
  usePhoneStore.setState({ tab: 'chat', handoutFocus: undefined });
  vi.stubGlobal('fetch', () =>
    Promise.resolve(
      gone
        ? new Response(JSON.stringify({ error: 'not_found', message: 'not found' }), {
            status: 404,
          })
        : new Response(JSON.stringify({ handout: { id: 'h1', title: 'Rules' } }), { status: 200 }),
    ),
  );
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const draw = async () => {
  await act(async () =>
    root.render(
      createElement(Theme, null, createElement(WhisperHandoutCard, { campaignId: 'c1', card })),
    ),
  );
  await act(async () => void (await new Promise((r) => setTimeout(r, 30))));
};

describe('a whisper’s handout card on the phone', () => {
  it('shows the title and the start of the note, and opens the handout', async () => {
    await draw();
    const button = host.querySelector<HTMLButtonElement>('button.phone-card-button');
    expect(button?.textContent).toContain('Rules');
    expect(button?.textContent).toContain('Be kind to the dragon.');
    await act(async () => button?.click());
    expect(usePhoneStore.getState().tab).toBe('handouts');
    expect(usePhoneStore.getState().handoutFocus).toBe('h1');
  });

  it('says “no longer available” with its title once the handout is gone, and opens nothing', async () => {
    gone = true;
    await draw();
    expect(host.querySelector('button.phone-card-button')).toBeNull();
    expect(host.textContent).toContain('Rules');
    expect(host.textContent).toContain('no longer available');
  });
});
