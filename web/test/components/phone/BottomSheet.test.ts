import { Theme } from '@radix-ui/themes';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { BottomSheet } from '../../../src/components/phone/BottomSheet.js';

const render = (open: boolean) =>
  renderToStaticMarkup(
    createElement(
      Theme,
      null,
      createElement(BottomSheet, {
        open,
        title: 'Contents',
        onClose: () => {},
        children: 'inside',
      }),
    ),
  );

describe('BottomSheet', () => {
  it('shows its title and content only while open', () => {
    const html = render(true);
    expect(html).toContain('Contents');
    expect(html).toContain('inside');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-label="Close"');
    expect(render(false)).not.toContain('role="dialog"');
  });
});
