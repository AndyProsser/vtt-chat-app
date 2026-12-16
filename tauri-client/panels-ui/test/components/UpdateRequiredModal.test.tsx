import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/** The blocking "update needed" screen: it asks, it never installs on its own, and it never traps anyone. */
const calls: string[] = [];
let versionCheck: Record<string, unknown> = {};
let found: Record<string, unknown> | null = null;
let canInstall = true;
let checkFails = false;
let installResult: unknown = null;
let signedOutHandler: ((reason: string) => void) | undefined;

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (command: string) => {
    calls.push(command);
    switch (command) {
      case 'server_version_check':
        return versionCheck;
      case 'account_sign_out':
        // Forgetting the server leaves nothing to compare against.
        versionCheck = { appVersion: '0.6.7', serverVersion: null, relation: 'unknown' };
        return { signedIn: false, server: null };
      case 'update_can_install':
        return canInstall;
      case 'update_check':
        if (checkFails) throw { code: 'x', message: 'the server did not answer' };
        return found;
      case 'update_install':
        return installResult;
      default:
        return null;
    }
  }),
}));
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async (event: string, handler: (e: { payload: string }) => void) => {
    if (event === 'session:signed-out') signedOutHandler = (r) => handler({ payload: r });
    return () => undefined;
  }),
}));

const older = {
  appVersion: '0.6.7',
  serverVersion: '0.7.0-dev.1',
  relation: 'appOlder',
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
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
  calls.length = 0;
  versionCheck = older;
  found = { version: '0.7.0-dev.1', current: '0.6.7', notes: null };
  canInstall = true;
  checkFails = false;
  installResult = null;
  signedOutHandler = undefined;
});
afterEach(() => document.body.replaceChildren());

async function draw(): Promise<void> {
  const { UpdateRequiredModal } = await import('../../src/components/UpdateRequiredModal.js');
  const host = document.createElement('div');
  document.body.append(host);
  await act(async () => {
    createRoot(host).render(
      <Theme>
        <UpdateRequiredModal />
      </Theme>,
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 40));
  });
}
const text = () => document.body.textContent ?? '';
const button = (label: string) =>
  [...document.body.querySelectorAll('button')].find((b) => b.textContent?.includes(label));
async function click(el: Element | null | undefined) {
  await act(async () => {
    el?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 20));
  });
}

describe('an app older than its server', () => {
  it('blocks the whole window, and looks for the update but does not install it', async () => {
    await draw();
    expect(document.body.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(text()).toContain('Your server runs 0.7.0 and this app is 0.6.7');
    expect(calls).toContain('update_check');
    expect(calls).not.toContain('update_install');
    expect(button('Update now')).toBeDefined();
  });

  it('installs only when the player presses Update now', async () => {
    await draw();
    await click(button('Update now'));
    expect(calls).toContain('update_install');
  });

  it('goes back to the button, with no error, when the password box is cancelled', async () => {
    installResult = { kind: 'cancelled' };
    await draw();
    await click(button('Update now'));
    expect(button('Update now')?.disabled).toBe(false);
    expect(text()).toContain('Version 0.7.0-dev.1 is ready');
    expect(calls).not.toContain('update_open_download');
  });

  it('opens the download page when this install cannot take what the server offers', async () => {
    installResult = { kind: 'use-download-page' };
    await draw();
    await click(button('Update now'));
    expect(calls).toContain('update_open_download');
    expect(button('Open download page')).toBeDefined();
  });

  it('says why a package would not install, and offers the download page', async () => {
    installResult = { kind: 'failed', message: 'dpkg: dependency problems' };
    await draw();
    await click(button('Update now'));
    expect(text()).toContain('dpkg: dependency problems');
    await click(button('Open download page'));
    expect(calls).toContain('update_open_download');
  });

  it('opens the download page instead when this install cannot update itself', async () => {
    canInstall = false;
    await draw();
    await click(button('Open download page'));
    expect(calls).toContain('update_open_download');
    expect(calls).not.toContain('update_install');
  });

  it('says so when the server has no matching build, and can check again', async () => {
    found = null;
    await draw();
    expect(text()).toContain('no matching app build');
    expect(button('Update now')).toBeUndefined();
    const before = calls.filter((c) => c === 'update_check').length;
    await click(button('Check again'));
    expect(calls.filter((c) => c === 'update_check').length).toBe(before + 1);
  });

  it('shows the failure and offers another try when the check fails', async () => {
    checkFails = true;
    await draw();
    expect(text()).toContain('the server did not answer');
    expect(button('Check again')).toBeDefined();
  });

  it('can always quit', async () => {
    await draw();
    await click(button('Quit'));
    expect(calls).toContain('app_quit');
  });
});

describe('the other cases', () => {
  it('tells the player to ask their operator when the app is newer, and offers no update', async () => {
    versionCheck = { appVersion: '0.8.0', serverVersion: '0.7.0', relation: 'appNewer' };
    await draw();
    expect(text()).toContain('Ask whoever runs your server to update it');
    expect(calls).not.toContain('update_check');
    expect(button('Update now')).toBeUndefined();
  });

  it('is absent when only the patch differs', async () => {
    versionCheck = { appVersion: '0.7.0', serverVersion: '0.7.1', relation: 'patchDiffers' };
    await draw();
    expect(document.body.querySelector('[role="alertdialog"]')).toBeNull();
    expect(calls).not.toContain('update_check');
  });

  it('appears when the server refuses the app on the live connection', async () => {
    versionCheck = { appVersion: '0.7.0', serverVersion: '0.7.0', relation: 'match' };
    await draw();
    expect(document.body.querySelector('[role="alertdialog"]')).toBeNull();
    await act(async () => signedOutHandler?.('incompatible-server'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(document.body.querySelector('[role="alertdialog"]')).not.toBeNull();
  });

  it('fills the window and cannot be dismissed: no Escape, no "use another server", only update or quit', async () => {
    await draw();
    const screen = document.body.querySelector('.vtt-block');
    expect(screen?.getAttribute('aria-modal')).toBe('true');
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.body.querySelector('.vtt-block')).not.toBeNull();
    expect(button('Use another server')).toBeUndefined();
    const labels = [...document.body.querySelectorAll('button')].map((b) => b.textContent);
    expect(labels).toEqual(['Change server', 'Quit', 'Update now']);
  });

  it('Change server signs out, forgets the server, and the screen goes away', async () => {
    await draw();
    const invokeMock = (await import('@tauri-apps/api/core')).invoke as unknown as {
      mock: { calls: [string, Record<string, unknown>?][] };
    };
    await click(button('Change server'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(calls).toContain('account_sign_out');
    const args = invokeMock.mock.calls.find(([c]) => c === 'account_sign_out')?.[1];
    expect(args).toEqual({ forgetServer: true });
    expect(document.body.querySelector('.vtt-block')).toBeNull();
  });

  it('forgets a live refusal too, so a refused app is not stuck behind the screen', async () => {
    versionCheck = { appVersion: '0.7.0', serverVersion: '0.7.0', relation: 'match' };
    await draw();
    await act(async () => signedOutHandler?.('incompatible-server'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(document.body.querySelector('.vtt-block')).not.toBeNull();
    await click(button('Change server'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(document.body.querySelector('.vtt-block')).toBeNull();
  });
});
