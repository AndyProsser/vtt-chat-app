// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

import { BackButton } from '../../src/components/BackButton.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('is an arrow with no text, still called Back for a screen reader', () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  const onClick = vi.fn();
  act(() => root.render(createElement(Theme, null, createElement(BackButton, { onClick }))));
  const button = host.querySelector('button')!;
  expect(button.textContent).toBe('');
  expect(button.querySelector('svg')).not.toBeNull();
  expect(button.getAttribute('aria-label')).toBe('Back');
  act(() => button.click());
  expect(onClick).toHaveBeenCalled();
  act(() => root.unmount());
});
