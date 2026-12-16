// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/lib/tauriBridge.js', () => ({
  accountErrorMessage: String,
  campaignApi: vi.fn(async () => ({})),
  campaignFile: vi.fn(() => new Promise<string>(() => undefined)),
}));

import { NotesPage } from '../../../src/components/notes/NotesPage.js';
import { campaignApi } from '../../../src/lib/tauriBridge.js';
import { requestView } from '../../../src/lib/viewRequest.js';
import type { GmNotesData } from '../../../src/types/index.js';

const data: GmNotesData = {
  body: 'Some notes.',
  updatedAt: 1,
  maxFileBytes: 1024,
  files: [
    {
      id: 'attachment-1',
      mediaId: 'media-1',
      name: 'Bestiary.pdf',
      kind: 'pdf',
      mime: 'application/pdf',
      bytes: 10,
      createdAt: 1,
    },
  ],
};

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
});

describe('NotesPage', () => {
  it('opens the attachment Recall asks for, named by its media file', async () => {
    requestView('notes-file', '', 'media-1');
    await act(async () => {
      root.render(
        <Theme>
          <NotesPage data={data} reload={() => undefined} />
        </Theme>,
      );
    });
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Bestiary.pdf');
  });
});

describe('NotesPage, while the notes change underneath', () => {
  const puts = () =>
    vi
      .mocked(campaignApi)
      .mock.calls.filter(([method]) => method === 'PUT')
      .map((c) => c[2]);
  let reloads: number;
  const draw = (over: Partial<GmNotesData>) =>
    act(async () => {
      root.render(
        <Theme>
          <NotesPage data={{ ...data, ...over }} reload={() => void reloads++} />
        </Theme>,
      );
    });
  const click = (name: string) =>
    act(async () =>
      [...host.querySelectorAll('button')]
        .find((b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name)!
        .click(),
    );
  const box = () => host.querySelector('textarea')!;
  const type = (value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        box(),
        value,
      );
      box().dispatchEvent(new Event('input', { bubbles: true }));
    });

  beforeEach(async () => {
    reloads = 0;
    vi.mocked(campaignApi).mockClear();
    await draw({});
    await click('Edit the notes');
  });

  it('takes the new text silently when nothing has been typed', async () => {
    await draw({ body: 'Imported notes.', updatedAt: 2 });
    expect(box().value).toBe('Imported notes.');
    expect(host.textContent).not.toContain('changed while you were editing');
  });

  it('asks before saving over them, and sends nothing until answered', async () => {
    await type('My words.');
    await draw({ body: 'Imported notes.', updatedAt: 2 });
    expect(box().value).toBe('My words.');
    await click('Save');
    expect(host.textContent).toContain('These notes changed while you were editing');
    expect(puts()).toEqual([]);
    await click('Save mine anyway');
    expect(puts()).toEqual([{ body: 'My words.' }]);
  });

  it('can show the new notes instead', async () => {
    await type('My words.');
    await draw({ body: 'Imported notes.', updatedAt: 2 });
    await click('Save');
    await click('Show the new notes');
    expect(box().value).toBe('Imported notes.');
    expect(puts()).toEqual([]);
  });

  it('saves as before when nothing changed underneath', async () => {
    await type('My words.');
    await click('Save');
    expect(puts()).toEqual([{ body: 'My words.' }]);
  });
});
