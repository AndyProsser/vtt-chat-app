import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const version = vi.hoisted(() => ({ current: { serverVersion: '0.9.3', features: null } }));
const bridge = vi.hoisted(() => ({
  portraitGet: vi.fn(),
  portraitLineAdd: vi.fn(),
  portraitLineEdit: vi.fn(),
  portraitLineRemove: vi.fn(),
  portraitLineAccept: vi.fn(),
}));
vi.mock('../../src/lib/tauriBridge.js', () => ({
  ...bridge,
  accountErrorMessage: (e: unknown) => String((e as { message?: string }).message),
}));
vi.mock('../../src/hooks/useVersionCheck.js', () => ({ useVersionCheck: () => version.current }));

import { PortraitSection } from '../../src/components/portrait/PortraitSection.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
const line = (id: string, text: string, approved = true) => ({
  id,
  text,
  source: 'sheet',
  edited: false,
  approved,
});

beforeEach(() => {
  vi.clearAllMocks();
  version.current = { serverVersion: '0.9.3', features: null };
  bridge.portraitGet.mockResolvedValue({ lines: [line('l1', 'Sleeps lightly')] });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const draw = () =>
  act(async () =>
    root.render(
      <Theme>
        <PortraitSection characterId="ch1" />
      </Theme>,
    ),
  );
const button = (label: string) => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
const type = (label: string, value: string) =>
  act(async () => {
    const input = host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

describe('PortraitSection', () => {
  it('shows the lines and who reads them, with no hooks for a player', async () => {
    await draw();
    expect(host.textContent).toContain('Sleeps lightly');
    expect(host.textContent).toContain('The bard uses these lines. The player can read them.');
    expect(host.textContent).not.toContain('Hooks');
    expect(host.textContent).toContain(
      'The DM also sees plot hooks drawn from your sheet’s writing',
    );
  });

  it('marks a waiting line and accepts it', async () => {
    bridge.portraitGet.mockResolvedValue({ lines: [line('l1', 'Sleeps lightly', false)] });
    bridge.portraitLineAccept.mockResolvedValue({ lines: [line('l1', 'Sleeps lightly')] });
    await draw();
    expect(host.textContent).toContain('Waiting to be accepted');
    await act(async () => button('Let the bard use this line').click());
    expect(bridge.portraitLineAccept).toHaveBeenCalledWith('ch1', 'l1');
    expect(host.textContent).not.toContain('Waiting to be accepted');
    expect(button('Let the bard use this line')).toBeNull();
  });

  it('shows the hooks it is given', async () => {
    bridge.portraitGet.mockResolvedValue({ lines: [], hooks: ['owes a debt'] });
    await draw();
    expect(host.textContent).toContain('owes a debt');
    expect(host.textContent).not.toContain('The DM also sees');
  });

  it('adds, edits and removes a line', async () => {
    bridge.portraitLineAdd.mockResolvedValue({ lines: [line('l2', 'Limps')] });
    bridge.portraitLineEdit.mockResolvedValue({ lines: [line('l2', 'Limps badly')] });
    bridge.portraitLineRemove.mockResolvedValue({ lines: [] });
    await draw();
    await type('A new line', 'Limps');
    await act(async () => button('Add the line').click());
    expect(bridge.portraitLineAdd).toHaveBeenCalledWith('ch1', 'Limps');
    await act(async () => button('Edit this line').click());
    await type('Edit the line', 'Limps badly');
    await act(async () => button('Save the line').click());
    expect(bridge.portraitLineEdit).toHaveBeenCalledWith('ch1', 'l2', 'Limps badly');
    await act(async () => button('Remove this line').click());
    expect(bridge.portraitLineRemove).toHaveBeenCalledWith('ch1', 'l2');
    expect(host.textContent).not.toContain('Limps');
  });

  it('keeps what was typed when the server refuses', async () => {
    bridge.portraitLineAdd.mockRejectedValue({ message: 'a portrait holds 8 lines' });
    await draw();
    await type('A new line', 'Limps');
    await act(async () => button('Add the line').click());
    expect(host.textContent).toContain('a portrait holds 8 lines');
    expect(host.querySelector<HTMLInputElement>('[aria-label="A new line"]')!.value).toBe('Limps');
  });

  it('is not there on an older server, or one without AI', async () => {
    version.current = { serverVersion: '0.9.2', features: null };
    await draw();
    expect(host.textContent).toBe('');
    version.current = { serverVersion: '0.9.3', features: { ai: false } as never };
    await draw();
    expect(host.textContent).toBe('');
    expect(bridge.portraitGet).not.toHaveBeenCalled();
  });
});
