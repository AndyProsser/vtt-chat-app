import { langUrlTransform, makeLangComponents } from '@vtt-chat-app/ui-kit';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

// Handouts may set a few words, or a whole inscription, in an in-world language (docs/architecture/RPG-MARKDOWN-EXTENSION.md).
const components = { ...makeLangComponents('vtt-md-link'), img: () => null };
/** Rich text only: a wide table scrolls inside its own box instead of stretching the panel. */
const richComponents = {
  ...components,
  table: ({ children }: { children?: React.ReactNode }) => (
    <div className="vtt-md-table">
      <table>{children}</table>
    </div>
  ),
};
const plugins = [remarkGfm];

/**
 * Handout text. Markdown only: raw HTML is dropped, pictures are not fetched (the app never loads
 * from the web) and links are shown as text, so a handout can format but never reach out. A `[words](lang:dwarvish)`
 * link, or a fenced block named for a language, is set in that language's font instead.
 *
 * `rich` adds tables, `- [ ]` checklists and ~~strikethrough~~ (GitHub-flavoured Markdown). Only handouts and
 * the Game Master's notes ask for it; descriptions, session notes and tales stay simple.
 */
export function MarkdownView({ text, rich = false }: { text: string; rich?: boolean }) {
  return (
    <div className="vtt-md">
      <Markdown
        skipHtml
        urlTransform={langUrlTransform}
        components={rich ? richComponents : components}
        remarkPlugins={rich ? plugins : []}
      >
        {text}
      </Markdown>
    </div>
  );
}
