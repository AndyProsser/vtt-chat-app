/**
 * The text of a Word file (.docx), for Lore Import. A docx is a zip holding XML; all that is wanted from it is the
 * words and where the paragraphs end, so this reads that and nothing else.
 */
import { strFromU8, unzipSync } from 'fflate';

const DOCUMENT = 'word/document.xml';
/** The most XML a document may inflate to. A long campaign bible is a few megabytes; a zip bomb is not. */
const MAX_XML_BYTES = 20 * 1024 * 1024;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] !== '#') return ENTITIES[name] ?? whole;
    const code =
      name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

/** Paragraph text from word/document.xml. Throws if the archive is not a docx or the XML inflates past 20 MB. */
export function docxText(bytes: Uint8Array): string {
  const files = unzipSync(bytes, {
    // Asked before anything is inflated, with the size the archive declares.
    filter: (file) => {
      if (file.name !== DOCUMENT) return false;
      if (Math.max(file.size, file.originalSize) > MAX_XML_BYTES)
        throw new Error('that document is too large to read');
      return true;
    },
  });
  const xml = files[DOCUMENT];
  if (!xml) throw new Error('that is not a Word document');
  const paragraphs: string[] = [];
  for (const block of strFromU8(xml).split('</w:p>')) {
    let text = '';
    for (const m of block.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(br|tab)\s*\/>/g))
      text += m[2] === 'br' ? '\n' : m[2] === 'tab' ? '\t' : decode(m[1] ?? '');
    if (text.trim() !== '') paragraphs.push(text.trim());
  }
  return paragraphs.join('\n\n');
}
