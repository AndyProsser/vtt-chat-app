import { Theme } from '@radix-ui/themes';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { InvitesAndRequests } from '../../../src/components/phone/InvitesAndRequests.js';

describe('InvitesAndRequests', () => {
  it('shows the join requests first, then the invite', () => {
    const html = renderToStaticMarkup(
      createElement(Theme, null, createElement(InvitesAndRequests, { campaignId: 'c1' })),
    );
    const requests = html.indexOf('Join requests');
    const invite = html.indexOf('Invite players');
    expect(requests).toBeGreaterThan(-1);
    expect(invite).toBeGreaterThan(requests);
  });
});
