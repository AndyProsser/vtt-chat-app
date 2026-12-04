// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CharacterDetail } from '../../../src/components/phone/CharacterDetail.js';
import { SheetLinkButton } from '../../../src/components/phone/SheetLinkButton.js';
import type { Member } from '../../../src/types/phone.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const draw = (node: React.ReactNode) =>
  act(async () => {
    root.render(createElement(Theme, null, node));
  });

describe('the sheet link on the phone', () => {
  it('is a link to the clean public address, opening in a new tab without the card around it reacting', async () => {
    const outer = vi.fn();
    await draw(
      createElement(
        'div',
        { onClick: outer },
        createElement(SheetLinkButton, {
          url: 'https://dndbeyond.com/characters/123/',
          name: 'Liath',
        }),
      ),
    );
    const a = host.querySelector('a') as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe('https://www.dndbeyond.com/characters/123');
    expect(a.target).toBe('_blank');
    expect(a.rel).toContain('noopener');
    expect(a.getAttribute('aria-label')).toBe("Open Liath's sheet on D&D Beyond");
    await act(async () => a.click());
    expect(outer).not.toHaveBeenCalled();
  });
  it('is not there for no sheet or an address that is not a D&D Beyond sheet', async () => {
    for (const url of [
      undefined,
      null,
      'https://evil.example/characters/1',
      'javascript:alert(1)',
    ]) {
      await draw(createElement(SheetLinkButton, { url, name: 'Liath' }));
      expect(host.querySelector('a')).toBeNull();
    }
  });
  it('is in the larger overlay too', async () => {
    const member = {
      userId: 'p1',
      displayName: 'Pat',
      role: 'player',
      character: { name: 'Liath', sheetUrl: 'https://www.dndbeyond.com/characters/42' },
    } as unknown as Member;
    const sheet = {
      armorClass: 16,
      maxHp: 32,
      passivePerception: 12,
      abilities: { str: 8, dex: 16, con: 12, int: 10, wis: 14, cha: 16 },
      senses: [],
    } as never;
    await draw(
      createElement(CharacterDetail, { member, sheet, open: true, onOpenChange: () => undefined }),
    );
    const a = document.body.querySelector('.phone-sheet-link-detail') as HTMLAnchorElement | null;
    expect(a?.getAttribute('href')).toBe('https://www.dndbeyond.com/characters/42');
  });
});
