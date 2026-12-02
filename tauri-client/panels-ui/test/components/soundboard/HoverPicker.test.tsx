import { Theme } from '@radix-ui/themes';
import { Clapperboard, Sparkles } from 'lucide-react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HoverPicker } from '../../../src/components/soundboard/HoverPicker.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const show = (disabled: boolean) =>
  act(() =>
    root.render(
      <Theme>
        <HoverPicker
          title="Scene"
          idle="No scene"
          idleIcon={Clapperboard}
          choices={[{ id: 'a', name: 'Tavern', icon: Sparkles }]}
          activeId={undefined}
          onChoose={() => {}}
          onStop={() => {}}
          disabled={disabled}
        />
      </Theme>,
    ),
  );

const hover = () => {
  const button = host.querySelector('button.vtt-hpick') as HTMLElement;
  act(() => {
    button.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    button.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true, pointerType: 'mouse' }));
    vi.advanceTimersByTime(500);
  });
};

describe('HoverPicker', () => {
  it('opens its choices on hover when it is usable', () => {
    show(false);
    hover();
    expect(document.querySelector('[role="listbox"]')).not.toBeNull();
  });

  it('keeps its choices closed on hover while it is disabled (voice not connected)', () => {
    show(true);
    hover();
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  });

  it('closes an open list when it becomes disabled', () => {
    show(false);
    hover();
    show(true);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  });
});
