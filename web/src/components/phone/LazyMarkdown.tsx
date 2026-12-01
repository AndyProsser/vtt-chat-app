import { lazy, Suspense } from 'react';

const MarkdownView = lazy(() => import('./MarkdownView.js'));

/**
 * Rendered Markdown, with the plain text showing for the instant the parser takes to arrive. `rich` turns on
 * tables and checklists (handouts and the Game Master's notes only).
 */
export function LazyMarkdown({ text, rich = false }: { text: string; rich?: boolean }) {
  return (
    <Suspense fallback={<div className="phone-note">{text}</div>}>
      <MarkdownView text={text} rich={rich} />
    </Suspense>
  );
}
