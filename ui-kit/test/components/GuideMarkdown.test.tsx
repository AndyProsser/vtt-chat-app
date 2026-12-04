// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { GuideMarkdown } from '../../src/components/GuideMarkdown.js';
import { guideImagePath } from '../../src/lib/guide.js';

const draw = (text: string): string =>
  renderToStaticMarkup(
    <GuideMarkdown text={text} imageSrc={guideImagePath} onOpenGuide={() => undefined} />,
  );

describe('GuideMarkdown', () => {
  it('gives headings the anchors the guides link to', () => {
    expect(draw('## 4. Voice')).toContain('<h2 id="4-voice">4. Voice</h2>');
  });
  it('draws a guide picture at its width, and drops any other picture', () => {
    const html = draw(
      '<img src="../images/screens/x.png" alt="The window" width="420"> ![](https://evil.test/p.png)',
    );
    expect(html).toContain('src="/help/images/screens/x.png"');
    expect(html).toContain('min(100%, 420px)');
    expect(html).not.toContain('evil.test');
  });
  it('never draws raw HTML', () => {
    expect(draw('<script>alert(1)</script> hello')).not.toContain('<script');
  });
  it('opens web links in a new tab, and shows a script link or a repository file link as plain text', () => {
    const html = draw(
      '[a](https://example.com) [b](javascript:alert(1)) [c](../architecture/X.md)',
    );
    expect(html).toContain('href="https://example.com" target="_blank" rel="noopener noreferrer"');
    expect(html).not.toContain('javascript:');
    // A link to a repository file is just words: no address, no GitHub.
    expect(html).not.toContain('github.com');
    expect(html).not.toContain('X.md"');
  });
});
