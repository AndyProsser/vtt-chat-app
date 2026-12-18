// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const opened = vi.hoisted(() => [] as string[]);
// The popup also holds the portrait, which is not what is tested here.
vi.mock('../../src/components/portrait/CharacterPortrait.js', () => ({
  CharacterPortrait: () => null,
}));
vi.mock('../../src/lib/tauriBridge.js', () => ({
  openExternalLink: vi.fn(async (url: string) => {
    opened.push(url);
  }),
}));

import { CharacterDetail } from '../../src/components/CharacterDetail.js';
import { SheetLinkButton } from '../../src/components/SheetLinkButton.js';
import type { Member } from '../../src/types/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  opened.length = 0;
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
    root.render(<Theme>{node}</Theme>);
  });

describe('the sheet link icon', () => {
  it('opens the clean public address in the browser, without also triggering the card around it', async () => {
    const outer = vi.fn();
    await draw(
      <div onClick={outer}>
        <SheetLinkButton url="https://dndbeyond.com/characters/123/?x=1" name="Liath" />
      </div>,
    );
    const button = host.querySelector('button[aria-label="Open Liath\'s sheet on D&D Beyond"]');
    expect(button).not.toBeNull();
    await act(async () => (button as HTMLElement).click());
    expect(opened).toEqual(['https://www.dndbeyond.com/characters/123']);
    expect(outer).not.toHaveBeenCalled();
  });
  it('is not there for no sheet, an older server, or an address that is not a D&D Beyond sheet', async () => {
    for (const url of [
      undefined,
      null,
      '',
      'https://evil.example/characters/1',
      'javascript:alert(1)',
    ]) {
      await draw(<SheetLinkButton url={url} name="Liath" />);
      expect(host.querySelector('button')).toBeNull();
    }
  });
});

describe('the larger character overlay', () => {
  const member = (sheetUrl?: string | null) =>
    ({
      userId: 'p1',
      displayName: 'Pat',
      role: 'player',
      character: { name: 'Liath', sheetUrl },
    }) as unknown as Member;
  const sheet = {
    armorClass: 16,
    maxHp: 32,
    passivePerception: 12,
    abilities: { str: 8, dex: 16, con: 12, int: 10, wis: 14, cha: 16 },
    senses: [],
  } as never;
  it('carries the link, for anyone who opens it', async () => {
    await draw(
      <CharacterDetail
        member={member('https://www.dndbeyond.com/characters/42')}
        sheet={sheet}
        open
        onOpenChange={() => undefined}
      />,
    );
    const button = document.body.querySelector('.vtt-sheet-link-detail') as HTMLElement | null;
    expect(button).not.toBeNull();
    await act(async () => button!.click());
    expect(opened).toEqual(['https://www.dndbeyond.com/characters/42']);
  });
  it('has no link icon for a character with no linked sheet address', async () => {
    await draw(
      <CharacterDetail member={member(null)} sheet={sheet} open onOpenChange={() => undefined} />,
    );
    expect(document.body.querySelector('.vtt-sheet-link')).toBeNull();
  });
});
