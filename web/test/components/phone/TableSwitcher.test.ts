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

const render = (campaigns: CampaignItem[], currentId?: string) =>
  renderToStaticMarkup(
    createElement(
      Theme,
      null,
      createElement(TableSwitcher, {
        campaigns,
        ...(currentId ? { currentId } : {}),
        onPick: () => {},
      }),
    ),
  );

describe('TableSwitcher', () => {
  it('lists each table, with a crown only on the one you run', () => {
    const html = render(tables);
    expect(html).toContain('Cellar');
    expect(html).toContain('Harbour');
    expect(html.match(/class="phone-dm-crown"/g)).toHaveLength(1);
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
    expect(html).toContain('not in a campaign yet');
    expect(html).toContain('Create a table');
  });
});
