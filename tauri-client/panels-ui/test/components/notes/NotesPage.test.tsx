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
