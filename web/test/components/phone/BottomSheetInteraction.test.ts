// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BottomSheet } from '../../../src/components/phone/BottomSheet.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no ResizeObserver, which Radix's tooltip (on the Close button) uses once it is focused.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let host: HTMLDivElement;
let root: Root;
const onClose = vi.fn();

const mount = () =>
  act(() => {
    root.render(
      createElement(
        Theme,
        null,
        createElement(BottomSheet, {
          open: true,
          title: 'Contents',
          onClose,
          children: [
            createElement('button', { id: 'a', key: 'a' }, 'A'),
            createElement('button', { id: 'b', key: 'b' }, 'B'),
          ],
        }),
      ),
    );
  });

beforeEach(() => {
  onClose.mockClear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const key = (k: string, shiftKey = false) =>
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, cancelable: true }),
    );
  });

describe('BottomSheet, as used', () => {
  it('closes on Escape', () => {
    mount();
    key('Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes when the dim area is tapped, but not when the sheet itself is', () => {
    mount();
    act(() => document.querySelector<HTMLElement>('.phone-bsheet')!.click());
    expect(onClose).not.toHaveBeenCalled();
    act(() => document.querySelector<HTMLElement>('.phone-bsheet-scrim')!.click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps Tab inside the sheet, wrapping from the last control to the first', () => {
    mount();
    const buttons = [...document.querySelectorAll<HTMLElement>('.phone-bsheet button')];
    buttons.at(-1)!.focus();
    key('Tab');
    expect(document.activeElement).toBe(buttons[0]);
    key('Tab', true);
    expect(document.activeElement).toBe(buttons.at(-1));
  });
});
