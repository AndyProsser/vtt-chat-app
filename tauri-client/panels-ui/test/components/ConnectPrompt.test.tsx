// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/lib/tauriBridge.js', () => ({
  accountErrorMessage: String,
  setMicrophoneMuted: vi.fn(),
  statusSet: vi.fn(),
}));

import { ConnectPrompt } from '../../src/components/ConnectPrompt.js';

let root: Root;
let host: HTMLElement;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe('ConnectPrompt', () => {
  it('opens with Connect focused, so Enter connects', async () => {
    await act(async () =>
      root.render(
        <Theme>
          <ConnectPrompt open onOpenChange={() => undefined} />
        </Theme>,
      ),
    );
    expect(document.activeElement?.textContent).toBe('Connect');
  });
});
