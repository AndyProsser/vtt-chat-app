import { describe, expect, it } from 'vitest';

import { markAll, markFirst } from '../../src/lib/highlight.js';

function page(html: string): HTMLElement {
  const root = document.createElement('div');
  root.insertAdjacentHTML('beforeend', html);
  return root;
}

describe('markFirst', () => {
  it('wraps the first match, case-insensitively, and leaves the text as it was', () => {
    const root = page('<p>The Dragon fell. A dragon rose.</p>');
    const mark = markFirst(root, 'dragon');
    expect(mark?.tagName).toBe('MARK');
    expect(mark?.textContent).toBe('Dragon');
    expect(root.textContent).toBe('The Dragon fell. A dragon rose.');
    expect(root.querySelectorAll('mark')).toHaveLength(1);
  });

  it('finds a match in a later element', () => {
    const root = page('<p>One</p><p>Two <b>needle</b></p>');
    expect(markFirst(root, 'needle')?.textContent).toBe('needle');
  });

  it('returns null, and changes nothing, when it is not there', () => {
    const root = page('<p>Nothing here</p>');
    expect(markFirst(root, 'dragon')).toBeNull();
    expect(root.querySelector('mark')).toBeNull();
  });

  it('returns null for an empty needle', () => {
    expect(markFirst(page('<p>x</p>'), '  ')).toBeNull();
  });
});

describe('markAll', () => {
  it('wraps every match, across elements, and returns the first', () => {
    const root = page('<p>A dragon, a Dragon.</p><p>No dragons here? dragon!</p>');
    const first = markAll(root, 'dragon');
    expect([...root.querySelectorAll('mark')].map((m) => m.textContent)).toEqual([
      'dragon',
      'Dragon',
      'dragon',
      'dragon',
    ]);
    expect(first).toBe(root.querySelector('mark'));
    expect(root.textContent).toBe('A dragon, a Dragon.No dragons here? dragon!');
  });

  it('gives null when nothing matches', () => {
    expect(markAll(page('<p>x</p>'), 'dragon')).toBeNull();
  });
});
