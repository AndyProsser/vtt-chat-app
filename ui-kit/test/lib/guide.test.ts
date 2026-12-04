import { describe, expect, it } from 'vitest';

import {
  GUIDES,
  classifyGuideLink,
  guideHeadings,
  guideImagePath,
  guidePath,
  headingSlug,
  guideImagesToMarkdown,
  helpRole,
} from '../../src/lib/guide.js';

describe('the guides', () => {
  it('names the four guides and where the server serves each', () => {
    expect(GUIDES.map((g) => g.id)).toEqual(['player', 'dm', 'install', 'operator']);
    expect(guidePath('install')).toBe('/help/guides/INSTALLING-THE-APP.md');
    expect(guidePath('dm')).toBe('/help/guides/DM-GUIDE.md');
    expect(guidePath('operator')).toBe('/help/guides/OPERATOR-GUIDE.md');
  });
});

describe('helpRole', () => {
  it('reads the role from ?role=, and anything else is a player', () => {
    expect(helpRole('?role=dm')).toBe('dm');
    expect(helpRole('?role=player')).toBe('player');
    expect(helpRole('?role=admin')).toBe('player');
    expect(helpRole('')).toBe('player');
  });
});

describe('guideImagePath', () => {
  it('turns a guide’s relative picture link into the served path', () => {
    expect(guideImagePath('../images/screens/desktop-handouts.png')).toBe(
      '/help/images/screens/desktop-handouts.png',
    );
  });
  it('refuses anything that is not one of the guides’ own pictures', () => {
    expect(guideImagePath('https://example.com/x.png')).toBeUndefined();
    expect(guideImagePath('//example.com/x.png')).toBeUndefined();
    expect(guideImagePath('../images/../../etc/passwd')).toBeUndefined();
    expect(guideImagePath('x.png')).toBeUndefined();
  });
});

describe('classifyGuideLink', () => {
  it('keeps a #section link inside the page', () => {
    expect(classifyGuideLink('#4-voice')).toEqual({ kind: 'anchor', id: '4-voice' });
  });
  it('opens another guide in the reader, with its section', () => {
    expect(classifyGuideLink('DM-GUIDE.md')).toEqual({ kind: 'guide', guide: 'dm' });
    expect(classifyGuideLink('PLAYER-GUIDE.md#3-status')).toEqual({
      kind: 'guide',
      guide: 'player',
      anchor: '3-status',
    });
  });
  it('opens the install guide in the reader', () => {
    expect(classifyGuideLink('INSTALLING-THE-APP.md#windows')).toEqual({
      kind: 'guide',
      guide: 'install',
      anchor: 'windows',
    });
  });
  it('shows a link to any other repository file, or to GitHub, as plain text: nothing sends a player there', () => {
    expect(classifyGuideLink('../architecture/NOTIFICATIONS.md')).toEqual({ kind: 'text' });
    expect(classifyGuideLink('../../README.md')).toEqual({ kind: 'text' });
    expect(classifyGuideLink('https://github.com/AndyProsser/vtt-chat-app')).toEqual({
      kind: 'text',
    });
    expect(classifyGuideLink('https://raw.githubusercontent.com/x/y/main/z.sh')).toEqual({
      kind: 'text',
    });
  });
  it('keeps any other web link as it is', () => {
    expect(classifyGuideLink('https://example.com/a')).toEqual({
      kind: 'external',
      href: 'https://example.com/a',
    });
  });
  it('shows anything unsafe or outside the repository as plain text', () => {
    expect(classifyGuideLink('javascript:alert(1)')).toEqual({ kind: 'text' });
    expect(classifyGuideLink('../../../../etc/passwd')).toEqual({ kind: 'text' });
    expect(classifyGuideLink('')).toEqual({ kind: 'text' });
  });
});

describe('headingSlug', () => {
  it('matches the anchors GitHub gives the headings, so the guides’ own links work', () => {
    expect(headingSlug('4. Voice')).toBe('4-voice');
    expect(headingSlug('3. Status: Online, Away, Offline')).toBe('3-status-online-away-offline');
    expect(headingSlug('When something is wrong')).toBe('when-something-is-wrong');
  });
});

describe('guideImagesToMarkdown', () => {
  it('turns the guides’ <img> tags into Markdown pictures that carry their width, so no raw HTML is ever drawn', () => {
    expect(
      guideImagesToMarkdown(
        'a <img src="../images/screens/x.png" alt="The window" width="420"> b <img src="../images/screens/y.png" alt="Phone" width="220">',
      ),
    ).toBe(
      'a ![The window](../images/screens/x.png "w420") b ![Phone](../images/screens/y.png "w220")',
    );
  });
  it('copes with no width, and leaves other HTML alone to be dropped', () => {
    expect(guideImagesToMarkdown('<img src="../images/a.png" alt="A">')).toBe(
      '![A](../images/a.png)',
    );
    expect(guideImagesToMarkdown('<script>x</script>')).toBe('<script>x</script>');
  });
});

describe('guideHeadings', () => {
  const md = [
    '# The guide',
    '',
    '## 1. Get the app',
    'text',
    '### Windows',
    '```',
    '## not a heading, it is code',
    '```',
    '## 2. `/say` and [links](x.md) **bold**',
    '#### too deep',
    '## 3. Status: Online, Away, Offline ##',
  ].join('\n');
  it('lists the sections and sub-sections in order, leaving out the title, code and deeper levels', () => {
    expect(guideHeadings(md).map((h) => [h.level, h.text])).toEqual([
      [2, '1. Get the app'],
      [3, 'Windows'],
      [2, '2. /say and links bold'],
      [2, '3. Status: Online, Away, Offline'],
    ]);
  });
  it('gives each the id the rendered heading has, so a jump lands on it', () => {
    expect(guideHeadings(md).map((h) => h.id)).toEqual([
      '1-get-the-app',
      'windows',
      '2-say-and-links-bold',
      '3-status-online-away-offline',
    ]);
    for (const h of guideHeadings(md)) expect(h.id).toBe(headingSlug(h.text));
  });
});
