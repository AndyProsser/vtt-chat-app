// @vitest-environment jsdom
import type { LoreStage } from '@vtt-chat-app/shared';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LoreStepper } from '../../../src/components/phone/lore/LoreStepper.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let picked: LoreStage[];

beforeEach(() => {
  picked = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const draw = (current: LoreStage) =>
  act(async () => {
    root.render(
      createElement(LoreStepper, {
        stages: [
          { stage: 'notes', count: 1 },
          { stage: 'loot', count: 6 },
        ],
        current,
        onSelect: (s: LoreStage) => void picked.push(s),
      }),
    );
  });
const tabs = () => [...host.querySelectorAll<HTMLElement>('[role="tab"]')];

describe('the phone review stepper', () => {
  it('shows a pill for each stage it is given, with its count', async () => {
    await draw('notes');
    expect(tabs().map((t) => t.textContent)).toEqual(['Notes1', 'Loot6']);
  });

  it('marks the current stage', async () => {
    await draw('loot');
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true']);
  });

  it('says which stage was tapped', async () => {
    await draw('notes');
    await act(async () => tabs()[1]!.click());
    expect(picked).toEqual(['loot']);
  });
});
