// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HandoutChatCard } from '../../../src/components/phone/HandoutChatCard.js';
import type { HandoutItem } from '../../../src/types/phone.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const item = (over: Partial<HandoutItem> = {}): HandoutItem => ({
  id: 'h1',
  title: 'Crypt map',
  kind: 'map',
  body: null,
  fileCount: 1,
  createdAt: 1,
  ...over,
});
const draw = (i: HandoutItem) =>
  act(async () => {
    root.render(createElement(Theme, null, createElement(HandoutChatCard, { item: i })));
  });

describe('a shared handout in the chat says who it was shared with', () => {
  it('marks the whole party, and private (chosen players)', async () => {
    await draw(item({ visibility: 'all' }));
    expect(host.querySelector('[aria-label="Shared with the whole party"]')).not.toBeNull();
    expect(host.querySelector('[aria-label="Shared privately"]')).toBeNull();
    await draw(item({ visibility: 'some' }));
    expect(host.querySelector('[aria-label="Shared privately"]')).not.toBeNull();
    expect(host.querySelector('[aria-label="Shared with the whole party"]')).toBeNull();
  });
  it('says nothing when the server does not say', async () => {
    await draw(item());
    expect(host.querySelector('[aria-label^="Shared"]')).toBeNull();
  });
});
