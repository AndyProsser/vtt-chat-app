import { forwardRef } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { isWebLink } from '../../lib/gmNotes.js';
import { openExternalLink } from '../../lib/tauriBridge.js';

/**
 * The Game Master's notes, drawn, with tables and `- [ ]` checklists (GitHub-flavoured Markdown). Raw HTML is dropped and pictures are not fetched (the app never loads from the
 * web), but links work: a web link opens in the system's default browser and never inside the app; any other
 * link is plain text.
 */
export const NotesMarkdown = forwardRef<HTMLDivElement, { text: string }>(function NotesMarkdown(
  { text },
  ref,
) {
  return (
    <div className="vtt-md vtt-notes-md" ref={ref}>
      <Markdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        components={{
          img: () => null,
          table: ({ children }) => (
            <div className="vtt-md-table">
              <table>{children}</table>
            </div>
          ),
          a: ({ href, children }) =>
            isWebLink(href) ? (
              <a
                href={href}
                className="vtt-md-anchor"
                rel="noreferrer noopener"
                onClick={(e) => {
                  e.preventDefault();
                  void openExternalLink(href).catch(console.error);
                }}
              >
                {children}
              </a>
            ) : (
              <span className="vtt-md-link">{children}</span>
            ),
        }}
      >
        {text}
      </Markdown>
    </div>
  );
});
