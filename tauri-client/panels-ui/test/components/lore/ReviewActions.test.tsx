// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AcceptAllButton, ReviewActions } from '../../../src/components/lore/ReviewActions.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
const calls: string[] = [];

beforeEach(() => {
  calls.length = 0;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const draw = (node: React.ReactNode) => act(async () => root.render(<Theme>{node}</Theme>));
const button = (name: string) =>
  [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === name);

describe('the Accept and Decline icons', () => {
  it('are two icon buttons, named for screen readers and on hover, with no words on them', async () => {
    await draw(
      <ReviewActions onAccept={() => calls.push('a')} onDecline={() => calls.push('d')} />,
    );
    expect(button('Accept')?.title).toBe('Accept');
    expect(button('Decline')?.title).toBe('Decline');
    expect(button('Accept')?.textContent).toBe('');
    expect(button('Accept')?.querySelector('svg')).not.toBeNull();
    await act(async () => button('Accept')!.click());
    await act(async () => button('Decline')!.click());
    expect(calls).toEqual(['a', 'd']);
  });

  it('can name the second one differently, and switch the first off', async () => {
    await draw(
      <ReviewActions
        declineLabel="Neither"
        acceptDisabled
        onAccept={() => calls.push('a')}
        onDecline={() => calls.push('d')}
      />,
    );
    expect(button('Neither')).toBeDefined();
    expect(button('Decline')).toBeUndefined();
    expect(button('Accept')?.disabled).toBe(true);
  });

  it('are replaced by a Transmute again button when asked', async () => {
    await draw(
      <ReviewActions
        buildAgain={() => calls.push('b')}
        onAccept={() => calls.push('a')}
        onDecline={() => calls.push('d')}
      />,
    );
    expect(button('Accept')).toBeUndefined();
    await act(async () =>
      [...document.querySelectorAll('button')]
        .find((b) => b.textContent === 'Transmute again')!
        .click(),
    );
    expect(calls).toEqual(['b']);
    expect(button('Decline')).toBeDefined();
  });
});

describe('the Accept all icon', () => {
  it('is one icon button named Accept all', async () => {
    await draw(<AcceptAllButton onClick={() => calls.push('all')} />);
    expect(button('Accept all')?.title).toBe('Accept all');
    expect(button('Accept all')?.textContent).toBe('');
    await act(async () => button('Accept all')!.click());
    expect(calls).toEqual(['all']);
  });
});
