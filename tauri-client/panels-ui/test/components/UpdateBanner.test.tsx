// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/** One update notice, not two: the "Update needed" screen and the quiet strip never show together. */
let relation = 'match';
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (command: string) => {
    switch (command) {
      case 'server_version_check':
        return { appVersion: '0.6.7', serverVersion: '0.7.1', relation };
      case 'update_can_install':
        return true;
      case 'update_check':
        return { version: '0.7.1', current: '0.6.7', notes: null };
      default:
        return null;
    }
  }),
}));
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async () => () => undefined),
}));

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() =>
  vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] }),
);
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

async function draw(): Promise<string> {
  const { UpdateBanner } = await import('../../src/components/UpdateBanner.js');
  const host = document.createElement('div');
  document.body.append(host);
  await act(async () => {
    createRoot(host).render(
      <Theme>
        <UpdateBanner />
      </Theme>,
    );
  });
  // The strip's first look is 15 s after the window opens; skip ahead rather than wait.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(16_000);
  });
  return host.textContent ?? '';
}

describe('the update strip', () => {
  it('shows when a newer build exists and nothing forces the update', async () => {
    relation = 'match';
    expect(await draw()).toContain('0.7.1');
  });
  it('stays away while the Update needed screen is up (it offers the same update)', async () => {
    relation = 'appOlder';
    expect(await draw()).toBe('');
  });
});
