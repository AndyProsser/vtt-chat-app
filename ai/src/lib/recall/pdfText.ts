import { execFile } from 'node:child_process';

/** A PDF that takes longer than this is skipped (its title stays searchable): Recall is never worth a stuck job. */
const PDF_TIMEOUT_MS = 30_000;
/** Plenty for a handout or a notes attachment; a huge book is cut rather than flooding the index. */
const PDF_MAX_BYTES = 2 * 1024 * 1024;

/**
 * The text of a PDF on disk, via poppler's `pdftotext` (in the worker image and the native install). Rejects on any
 * failure; the indexer logs it and indexes the rest.
 */
export function pdfText(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'pdftotext',
      ['-layout', '-enc', 'UTF-8', path, '-'],
      { timeout: PDF_TIMEOUT_MS, maxBuffer: PDF_MAX_BYTES, encoding: 'utf8' },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
  });
}
