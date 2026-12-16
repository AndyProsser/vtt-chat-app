// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

let finish: (result: unknown) => void = () => undefined;
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn((command: string) => {
    switch (command) {
      case 'update_can_install':
        return Promise.resolve(true);
      case 'update_check':
        return Promise.resolve({ version: '0.9.1', current: '0.9.0', notes: null });
      case 'update_install':
        return new Promise((resolve) => (finish = resolve));
      default:
        return Promise.resolve(null);
    }
  }),
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => undefined) }));

import { AppSection } from '../../../src/components/settings/AppSection.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => document.body.replaceChildren());

it('the Update button says it is updating, and cannot be pressed again, until it is over', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <Theme>
        <AppSection />
      </Theme>,
    ),
  );
  const button = (text: string) =>
    [...host.querySelectorAll('button')].find((b) => b.textContent === text);
  const click = (text: string) => act(async () => button(text)!.click());
  await click('Check for updates');
  await click('Restart to update');
  expect(button('Updating…')?.disabled).toBe(true);
  expect(button('Restart to update')).toBeUndefined();
  // The password box was cancelled: the button comes back.
  await act(async () => finish({ kind: 'cancelled' }));
  expect(button('Restart to update')?.disabled).toBe(false);
  act(() => root.unmount());
});
