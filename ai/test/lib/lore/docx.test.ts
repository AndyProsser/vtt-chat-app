import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { docxText } from '../../../src/lib/lore/docx.js';

const doc = (body: string) =>
  zipSync({
    'word/document.xml': strToU8(
      `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${body}</w:body></w:document>`,
    ),
  });
const p = (...runs: string[]) =>
  `<w:p><w:pPr><w:jc w:val="left"/></w:pPr>${runs.map((r) => `<w:r><w:t xml:space="preserve">${r}</w:t></w:r>`).join('')}</w:p>`;

describe('docxText', () => {
  it('gives the paragraphs with a blank line between them, entities decoded', () => {
    expect(
      docxText(doc(p('Salt &amp; ', 'iron.') + p('Ma Tide said &quot;no&quot; &#8212; twice.'))),
    ).toBe('Salt & iron.\n\nMa Tide said "no" — twice.');
  });

  it('keeps line breaks and tabs inside a paragraph', () => {
    expect(
      docxText(
        doc('<w:p><w:r><w:t>one</w:t><w:br/><w:t>two</w:t><w:tab/><w:t>three</w:t></w:r></w:p>'),
      ),
    ).toBe('one\ntwo\tthree');
  });

  it('refuses a zip with no document in it', () => {
    expect(() => docxText(zipSync({ 'hello.txt': strToU8('hi') }))).toThrow();
  });

  it('refuses something that is not a zip', () => {
    expect(() => docxText(strToU8('not a zip at all'))).toThrow();
  });

  it('refuses a document that inflates past the limit while claiming to be small', () => {
    const bytes = zipSync({ 'word/document.xml': new Uint8Array(25 * 1024 * 1024).fill(32) });
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let at = 0;
    while (view.getUint32(at, true) !== 0x02014b50) at += 1;
    view.setUint32(at + 24, 100, true);
    view.setUint32(22, 100, true);
    expect(() => docxText(bytes)).toThrow(/too large/);
  });

  it('refuses a document over the size limit, from what the archive declares', () => {
    const big = new Uint8Array(21 * 1024 * 1024).fill(32);
    expect(() => docxText(zipSync({ 'word/document.xml': big }, { level: 0 }))).toThrow(
      /too large/,
    );
  });
});
