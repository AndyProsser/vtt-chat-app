/**
 * The help guides (0.7.2): which there are, where the server holds them, and how a guide's own links and pictures
 * are read. Shared by the web app and the desktop app, which both draw the same Markdown.
 */

export type GuideId = 'player' | 'dm' | 'install' | 'operator';
export type HelpRole = 'player' | 'dm';

export interface GuideInfo {
  id: GuideId;
  label: string;
  /** The file name, kept as in `docs/guides/` so the guides' links to each other work as written. */
  file: string;
}

export const GUIDES: readonly GuideInfo[] = [
  { id: 'player', label: 'Player', file: 'PLAYER-GUIDE.md' },
  { id: 'dm', label: 'DM', file: 'DM-GUIDE.md' },
  { id: 'install', label: 'Install', file: 'INSTALLING-THE-APP.md' },
  { id: 'operator', label: 'Operator', file: 'OPERATOR-GUIDE.md' },
];

/** Where the server serves a guide's Markdown (`/help` is outside `/api`: no REST route, no protocol change). */
export const guidePath = (id: GuideId): string =>
  `/help/guides/${GUIDES.find((g) => g.id === id)!.file}`;

/** `?role=dm` opens the DM's page; anything else is the player's. */
export const helpRole = (search: string): HelpRole =>
  new URLSearchParams(search).get('role') === 'dm' ? 'dm' : 'player';

/** `../images/screens/x.png` (as the guides write it) to the path the server serves it at. Only the guides' own pictures. */
export function guideImagePath(src: string): string | undefined {
  const match = /^\.\.\/images\/((?:[\w-]+\/)*[\w.-]+\.(?:png|jpe?g|gif|webp|svg))$/.exec(src);
  if (!match || match[1]!.split('/').includes('..')) return undefined;
  return `/help/images/${match[1]}`;
}

export type GuideLink =
  | { kind: 'anchor'; id: string }
  | { kind: 'guide'; guide: GuideId; anchor?: string }
  | { kind: 'external'; href: string }
  | { kind: 'text' };

/** Links to GitHub are never followed from a guide. */
const GITHUB = /^https?:\/\/([\w-]+\.)*(github\.com|githubusercontent\.com)(\/|$|:)/i;

/**
 * What a link in a guide does: a `#section` stays on the page, another guide opens in the reader, and a web link is kept.
 * Anything else (another file in the repository, a script, a link to GitHub) is shown as plain text: the apps send a
 * player nowhere near GitHub (Andy, 2026-12-04).
 */
export function classifyGuideLink(href: string): GuideLink {
  if (href === '') return { kind: 'text' };
  if (href.startsWith('#')) return { kind: 'anchor', id: href.slice(1) };
  if (/^https?:\/\//i.test(href))
    return GITHUB.test(href) ? { kind: 'text' } : { kind: 'external', href };
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return { kind: 'text' };
  const [path = '', anchor] = href.split('#');
  const guide = GUIDES.find((g) => g.file === path);
  if (guide)
    return anchor ? { kind: 'guide', guide: guide.id, anchor } : { kind: 'guide', guide: guide.id };
  return { kind: 'text' };
}

/** The anchor GitHub gives a heading: lower case, spaces to hyphens, punctuation dropped. */
export const headingSlug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s/g, '-');

/**
 * The guides set their pictures with `<img src alt width>` (so GitHub shows them at a sensible size). The apps never draw raw HTML,
 * so each such tag becomes a Markdown picture with the width in its title (`"w420"`), which the renderer reads.
 */
export const guideImagesToMarkdown = (markdown: string): string =>
  markdown.replace(/<img\s+([^>]*?)\/?>/gi, (whole, attrs: string) => {
    const attr = (name: string) => new RegExp(`\\b${name}="([^"]*)"`, 'i').exec(attrs)?.[1];
    const src = attr('src');
    if (!src) return whole;
    const alt = (attr('alt') ?? '').replace(/[[\]]/g, '');
    const width = attr('width');
    return `![${alt}](${src}${width && /^\d+$/.test(width) ? ` "w${width}"` : ''})`;
  });

/** The width a picture asked for (`"w420"` in its title), if any. */
export const guideImageWidth = (title: string | undefined): number | undefined => {
  const m = /^w(\d+)$/.exec(title ?? '');
  return m ? Number(m[1]) : undefined;
};

export interface GuideHeading {
  level: 2 | 3;
  text: string;
  /** The id the rendered heading has (`headingSlug` of its text), so a jump lands on it. */
  id: string;
}

/** A heading's words as they are drawn: links, code marks and emphasis are gone, only the text is left. */
const plainHeading = (raw: string): string =>
  raw
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[`*_~]/g, (c) => (c === '_' ? c : ''))
    .replace(/\s+#+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();

/** The sections and sub-sections of a guide, in order, for its Contents list. The title, code blocks and deeper levels are left out. */
export function guideHeadings(markdown: string): GuideHeading[] {
  const out: GuideHeading[] = [];
  let fenced = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const m = /^(#{2,3})\s+(.+)$/.exec(line);
    if (!m) continue;
    const text = plainHeading(m[2]!);
    if (text) out.push({ level: m[1]!.length === 2 ? 2 : 3, text, id: headingSlug(text) });
  }
  return out;
}
