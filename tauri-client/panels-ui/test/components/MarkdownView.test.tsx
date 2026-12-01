import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { MarkdownView } from '../../src/components/MarkdownView.js';

const render = (text: string) => renderToStaticMarkup(<MarkdownView text={text} />);

describe('MarkdownView (desktop)', () => {
  it('sets a lang: link in its language’s font', () => {
    const html = render('It reads [Khazad ul barak](lang:dwarvish).');
    expect(html).toContain('data-lang="dwarvish"');
    expect(html).toContain('Alegreya SC');
    expect(html).toContain('Khazad ul barak');
    expect(html).not.toContain('<a');
  });

  it('sets a fenced block named for a language in its font', () => {
    const html = render('```elvish\nNamárië\n```');
    expect(html).toContain('ui-lang-block');
    expect(html).toContain('Namárië');
  });

  it('still shows an ordinary link as inert text and drops pictures', () => {
    const html = render('See [the map](https://example.com) ![x](https://example.com/x.png)');
    expect(html).toContain('<span class="vtt-md-link">the map</span>');
    expect(html).not.toContain('href');
    expect(html).not.toContain('<img');
  });

  it('leaves ordinary code alone', () => {
    expect(render('```ts\nlet a = 1\n```')).toContain('<pre><code class="language-ts">');
  });

  const table = '| Name | Role |\n|---|---|\n| Bunt | Quest giver |';
  const tasks = '- [ ] Stat the dragon\n- [x] Print the map';

  it('leaves a table and a checklist as plain text unless the view is rich', () => {
    expect(render(table)).not.toContain('<table');
    expect(render(tasks)).not.toContain('type="checkbox"');
  });

  it('draws a table and a checklist when rich, with the checkboxes read-only', () => {
    const asTable = renderToStaticMarkup(<MarkdownView text={table} rich />);
    expect(asTable).toContain('<table>');
    expect(asTable).toContain('<th>Name</th>');
    expect(asTable).toContain('<td>Bunt</td>');
    expect(asTable).toContain('vtt-md-table');
    const asTasks = renderToStaticMarkup(<MarkdownView text={tasks} rich />);
    expect(asTasks).toContain('contains-task-list');
    expect(asTasks.match(/type="checkbox"/g)).toHaveLength(2);
    expect(asTasks).toContain('disabled');
    expect(asTasks).toContain('checked');
  });

  it('numbers an ordered list, rich or not', () => {
    expect(render('1. one\n2. two')).toContain('<ol>');
  });

  it('still shows links as inert text when rich (a bare web address is not made clickable)', () => {
    const html = renderToStaticMarkup(<MarkdownView text="see https://example.com now" rich />);
    expect(html).not.toContain('href');
  });
});
