import { Theme } from '@radix-ui/themes';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { TableSwitcher } from '../../../src/components/phone/TableSwitcher.js';
import type { CampaignItem } from '../../../src/types/phone.js';

const tables: CampaignItem[] = [
  { id: 'a', name: 'Cellar', role: 'dm' },
  { id: 'b', name: 'Harbour', role: 'player' },
];

const render = (campaigns: CampaignItem[], currentId?: string, canCreate?: boolean) =>
  renderToStaticMarkup(
    createElement(
      Theme,
      null,
      createElement(TableSwitcher, {
        campaigns,
        ...(currentId ? { currentId } : {}),
        ...(canCreate === undefined ? {} : { canCreate }),
        onPick: () => {},
      }),
    ),
  );

describe('TableSwitcher', () => {
  it('lists each table, with the DM role only on the one you run', () => {
    const html = render(tables);
    expect(html).toContain('Cellar');
    expect(html).toContain('Harbour');
    expect(html.match(/You are the DM here/g)).toHaveLength(1);
    expect(html.match(/You are a player here/g)).toHaveLength(1);
  });

  it('marks the table you are in', () => {
    const html = render(tables, 'b');
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
  });

  it('offers find, join with a code and create', () => {
    const html = render(tables);
    expect(html).toContain('Find a table');
    expect(html).toContain('Join with a code');
    expect(html).toContain('Create a table');
  });

  it('with no tables, says so and still offers the three actions', () => {
    const html = render([]);
    expect(html).toContain('not at a table yet');
    expect(html).toContain('Create a table');
  });

  it('names the DM on every table, including the ones you run', () => {
    const html = render([
      { id: 'a', name: 'Cellar', role: 'dm', dmName: 'Me' },
      { id: 'b', name: 'Harbour', role: 'player', dmName: 'Dana' },
    ]);
    expect(html).toContain('Dana');
    expect(html).toContain('>Me<');
    expect(html).not.toContain('GM ');
  });

  it('greys out Create a table, with the reason, when the server keeps creation for its admin', () => {
    const closed = render(tables, undefined, false);
    // The button reads "Create" on a phone; its accessible name keeps the full wording and the reason.
    expect(closed).toMatch(/<button[^>]*aria-label="Create a table: only[^"]*"[^>]*disabled=""/);
    expect(closed).toContain('only this server’s admin can create tables');
    const open = render(tables, undefined, true);
    expect(open).not.toContain('only this server’s admin can create tables');
    expect(open).toMatch(/<button[^>]*aria-label="Create a table"/);
    expect(open).not.toMatch(/<button[^>]*aria-label="Create a table[^"]*"[^>]*disabled=""/);
  });
});
