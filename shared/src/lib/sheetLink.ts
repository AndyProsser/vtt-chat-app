const SHEET =
  /^https:\/\/(?:www\.)?dndbeyond\.com\/(?:profile\/[^/@\s]+\/)?characters\/(\d{1,12})(?:[/?#].*)?$/i;

/**
 * The address to open for a character's linked D&D Beyond sheet, or `undefined` when there is none (no link, an older
 * server) or it is not a D&D Beyond character page. The apps hand this to the person's own browser, so only that one
 * kind of address ever passes, rewritten to the clean public form.
 */
export function sheetLink(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  const id = SHEET.exec(url.trim())?.[1];
  return id === undefined ? undefined : `https://www.dndbeyond.com/characters/${id}`;
}
