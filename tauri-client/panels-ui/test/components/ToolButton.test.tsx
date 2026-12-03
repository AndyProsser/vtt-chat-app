import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { badgeText } from '../../src/lib/badge.js';

describe('badgeText', () => {
  it.each([
    [1, '1'],
    [9, '9'],
    [10, '9+'],
    [250, '9+'],
  ])('%i reads %s', (n, text) => {
    expect(badgeText(n)).toBe(text);
  });
  it('is nothing for zero, negative or no count', () => {
    expect(badgeText(0)).toBeUndefined();
    expect(badgeText(-2)).toBeUndefined();
    expect(badgeText(undefined)).toBeUndefined();
  });
});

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
afterEach(() => document.body.replaceChildren());

async function draw(badge?: number) {
  const { ToolButton } = await import('../../src/components/ToolButton.js');
  const host = document.createElement('div');
  document.body.append(host);
  await act(async () => {
    createRoot(host).render(
      <Theme>
        <ToolButton label="Session history" {...(badge === undefined ? {} : { badge })}>
          <i />
        </ToolButton>
      </Theme>,
    );
  });
  return host;
}

describe('a tool button with a count', () => {
  it('shows the count as a badge on its top-right corner, not beside the icon', async () => {
    const host = await draw(3);
    const badge = host.querySelector('button .vtt-badge');
    expect(badge?.textContent).toBe('3');
    expect(host.querySelector('.vtt-tool-text')).toBeNull();
  });
  it('says 9+ above nine', async () => {
    expect((await draw(12)).querySelector('.vtt-badge')?.textContent).toBe('9+');
  });
  it('has no badge for zero or no count, and the badge is not read out twice', async () => {
    expect((await draw(0)).querySelector('.vtt-badge')).toBeNull();
    document.body.replaceChildren();
    const host = await draw(2);
    expect(host.querySelector('.vtt-badge')?.getAttribute('aria-hidden')).toBe('true');
  });
});
