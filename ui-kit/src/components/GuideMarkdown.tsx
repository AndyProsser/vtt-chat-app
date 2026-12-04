import type { Components, Options } from 'react-markdown';
import Markdown from 'react-markdown';
import { Children, type MouseEvent, type ReactNode } from 'react';

import {
  classifyGuideLink,
  guideImageWidth,
  guideImagesToMarkdown,
  headingSlug,
  type GuideId,
} from '../lib/guide.js';

export interface GuideMarkdownProps {
  /** The guide's Markdown, as the server holds it. */
  text: string;
  /** Add `[remarkGfm]` for tables: the guides use them, and this package does not depend on the plugin. */
  remarkPlugins?: Options['remarkPlugins'];
  /** The address a picture is drawn from (the web app: the server's path; the desktop: a data URL it fetched). */
  imageSrc: (path: string) => string | undefined;
  /** Another guide was clicked: show it (and scroll to `anchor`). */
  onOpenGuide: (guide: GuideId, anchor?: string) => void;
  /** Which guides this reader can show; a link to any other is plain text. Omitted: all of them. */
  canOpen?: (guide: GuideId) => boolean;
  /** An outside link was clicked. The desktop passes its system-browser opener, so the panel's webview never navigates away; the web app leaves it out and the link opens in a new tab. */
  onOpenExternal?: (href: string) => void;
}

const textOf = (children: ReactNode): string =>
  Children.toArray(children)
    .map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : ''))
    .join('');

const heading =
  (Tag: 'h1' | 'h2' | 'h3' | 'h4') =>
  ({ children }: { children?: ReactNode }) => (
    <Tag id={headingSlug(textOf(children))}>{children}</Tag>
  );

/**
 * A help guide, drawn from its Markdown (0.7.2). Raw HTML is never drawn (the guides' `<img>` tags become pictures first),
 * only the guides' own pictures load, and a link goes where `classifyGuideLink` says: a section on the page, another guide
 * in the reader, GitHub or the web in the browser, or nowhere (plain text).
 */
export function GuideMarkdown({
  text,
  remarkPlugins,
  imageSrc,
  onOpenGuide,
  onOpenExternal,
  canOpen,
}: GuideMarkdownProps) {
  const components: Components = {
    h1: heading('h1'),
    h2: heading('h2'),
    h3: heading('h3'),
    h4: heading('h4'),
    img: ({ src, alt, title }) => {
      const resolved = typeof src === 'string' ? imageSrc(src) : undefined;
      if (!resolved) return null;
      const width = guideImageWidth(title);
      return (
        <img
          className="ui-guide-img"
          src={resolved}
          alt={alt ?? ''}
          loading="lazy"
          {...(width ? { style: { width: `min(100%, ${width}px)` } } : {})}
        />
      );
    },
    a: ({ href, children }) => {
      const link = classifyGuideLink(href ?? '');
      if (link.kind === 'text') return <span>{children}</span>;
      if (link.kind === 'anchor')
        return (
          <a
            href={`#${link.id}`}
            onClick={(event) => {
              event.preventDefault();
              document.getElementById(link.id)?.scrollIntoView({ block: 'start' });
            }}
          >
            {children}
          </a>
        );
      if (link.kind === 'guide' && canOpen && !canOpen(link.guide)) return <span>{children}</span>;
      if (link.kind === 'guide')
        return (
          <a
            href={`#${link.anchor ?? ''}`}
            onClick={(event) => {
              event.preventDefault();
              onOpenGuide(link.guide, link.anchor);
            }}
          >
            {children}
          </a>
        );
      return (
        <a
          href={link.href}
          target="_blank"
          rel="noopener noreferrer"
          {...(onOpenExternal
            ? {
                onClick: (event: MouseEvent<HTMLAnchorElement>) => {
                  event.preventDefault();
                  onOpenExternal(link.href);
                },
              }
            : {})}
        >
          {children}
        </a>
      );
    },
  };
  return (
    <div className="ui-guide">
      <Markdown
        skipHtml
        urlTransform={(url) => url}
        components={components}
        {...(remarkPlugins ? { remarkPlugins } : {})}
      >
        {guideImagesToMarkdown(text)}
      </Markdown>
    </div>
  );
}
