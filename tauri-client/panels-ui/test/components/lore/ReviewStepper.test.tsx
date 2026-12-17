// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import type { LoreStage } from '@vtt-chat-app/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ReviewStepper } from '../../../src/components/lore/ReviewStepper.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
const picked: LoreStage[] = [];

beforeEach(() => {
  picked.length = 0;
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
      <Theme>
        <ReviewStepper
          stages={[
            { stage: 'notes', count: 1 },
            { stage: 'loot', count: 6 },
          ]}
          current={current}
          onSelect={(s) => void picked.push(s)}
        />
      </Theme>,
    );
  });
const tabs = () => [...document.querySelectorAll<HTMLElement>('[role="tab"]')];

describe('the review stepper', () => {
  it('shows one pill for each stage it is given, with its count', async () => {
    await draw('notes');
    expect(tabs().map((t) => t.textContent)).toEqual(['Notes1', 'Loot6']);
  });

  it('marks the current stage', async () => {
    await draw('loot');
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true']);
  });

  it('says which stage was chosen', async () => {
    await draw('notes');
    await act(async () => tabs()[1]!.click());
    expect(picked).toEqual(['loot']);
  });
});
