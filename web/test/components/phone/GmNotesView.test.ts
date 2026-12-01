import { Theme } from '@radix-ui/themes';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type { GmNotesData } from '../../../src/types/phone.js';
import { GmNotesView } from '../../../src/components/phone/GmNotesView.js';

const data = (over: Partial<GmNotesData> = {}): GmNotesData => ({
  body: '# Notes\n\n## Secrets\nThe mayor is a ghoul.\n\n## Places\nSkelling.',
  updatedAt: 1,
  maxFileBytes: 5 * 1024 * 1024,
  files: [
    {
      id: 'f1',
      name: 'harbour map.png',
      kind: 'image',
      mime: 'image/png',
      bytes: 840 * 1024,
      createdAt: 1,
    },
    {
      id: 'f2',
      name: 'cult.pdf',
      kind: 'pdf',
      mime: 'application/pdf',
      bytes: 3_400_000,
      createdAt: 2,
    },
  ],
  ...over,
});

const render = (d: GmNotesData, extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(
      Theme,
      null,
      createElement(GmNotesView, {
        data: d,
        busy: false,
        onEdit: () => undefined,
        onOpenFile: () => undefined,
        onDeleteFile: () => undefined,
        onAttach: () => undefined,
        ...extra,
      }),
    ),
  );

describe('GmNotesView', () => {
  it('shows the page', () => {
    expect(render(data())).toContain('The mayor is a ghoul.');
  });

  it('has a Contents button once there are headings, and not before', () => {
    expect(render(data())).toContain('aria-label="Contents"');
    expect(render(data({ body: 'No headings, just words.' }))).not.toContain(
      'aria-label="Contents"',
    );
  });

  it('no longer lists the headings and attachments at the foot of the page', () => {
    const html = render(data());
    expect(html).not.toContain('Jump to');
    expect(html).not.toContain('Attach a picture or PDF');
  });

  it('shows the attachment count on the paperclip, even when it is zero', () => {
    expect(render(data())).toContain('aria-label="Attachments (2)"');
    expect(render(data({ files: [] }))).toContain('aria-label="Attachments (0)"');
  });

  it('invites the Game Master to write when the page is empty', () => {
    const html = render(data({ body: '  ', files: [] }));
    expect(html).toMatch(/Nothing here yet/);
  });

  it('can be edited', () => {
    expect(render(data())).toContain('Edit the notes');
  });

  it('shows why something failed', () => {
    expect(render(data(), { error: 'That file is empty.' })).toContain('That file is empty.');
  });

  it('keeps the error in view above the page, where a closed sheet leaves it', () => {
    const html = render(data(), { error: 'That file is too big.', initialSheet: 'files' });
    expect(html.match(/That file is too big\./g)?.length).toBeGreaterThanOrEqual(2);
  });
});
