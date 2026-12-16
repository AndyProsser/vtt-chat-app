/**
 * The text of a Word file (.docx), for Lore Import. A docx is a zip holding XML; all that is wanted from it is the
 * words and where the paragraphs end, so this reads that one entry and nothing else.
 *
 * The zip is walked by hand and inflated with zlib because a zip's own claims about its sizes are the uploader's to
 * write: `maxOutputLength` stops at the bytes that actually come out, whatever the archive says.
 */
import { inflateRawSync } from 'node:zlib';

const DOCUMENT = 'word/document.xml';
/** The most XML a document may inflate to. A long campaign bible is a few megabytes; a zip bomb is not. */
const MAX_XML_BYTES = 20 * 1024 * 1024;

const tooLarge = () => new Error('that document is too large to read');

function documentXml(bytes: Uint8Array): Buffer {
  const zip = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record is the last thing in the file, behind a comment of at most 65,535 bytes.
  let end = zip.length - 22;
  const floor = Math.max(0, end - 65_535);
  while (end >= floor && zip.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < floor) throw new Error('that is not a Word document');
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left -= 1) {
    if (zip.readUInt32LE(at) !== 0x02014b50) break;
    const nameLength = zip.readUInt16LE(at + 28);
    if (zip.toString('utf8', at + 46, at + 46 + nameLength) === DOCUMENT) {
      const method = zip.readUInt16LE(at + 10);
      const local = zip.readUInt32LE(at + 42);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + zip.readUInt32LE(at + 20));
      if (method === 0) {
        if (data.length > MAX_XML_BYTES) throw tooLarge();
        return data;
      }
      if (method !== 8) break;
      try {
        return inflateRawSync(data, { maxOutputLength: MAX_XML_BYTES });
      } catch (error) {
        if ((error as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') throw tooLarge();
        throw error;
      }
    }
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  throw new Error('that is not a Word document');
}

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
  const paragraphs: string[] = [];
  for (const block of documentXml(bytes).toString('utf8').split('</w:p>')) {
    let text = '';
    for (const m of block.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(br|tab)\s*\/>/g))
      text += m[2] === 'br' ? '\n' : m[2] === 'tab' ? '\t' : decode(m[1] ?? '');
    if (text.trim() !== '') paragraphs.push(text.trim());
  }
  return paragraphs.join('\n\n');
}
