import { langUrlTransform, makeLangComponents } from '@vtt-chat-app/ui-kit';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

// Notes and handouts may set a few words, or a whole inscription, in an in-world language (docs/architecture/RPG-MARKDOWN-EXTENSION.md).
const components = { ...makeLangComponents('phone-md-link'), img: () => null };
/** Rich text only: a wide table scrolls inside its own box instead of stretching the screen. */
const richComponents = {
  ...components,
  table: ({ children }: { children?: React.ReactNode }) => (
    <div className="phone-md-table">
      <table>{children}</table>
    </div>
  ),
};
const plugins = [remarkGfm];

/**
 * Note and session text. Markdown only: raw HTML is dropped, pictures are not fetched and links are shown as
 * text, so a note can format but never reach out. The same rules as the desktop app's handout viewer, including
 * `[words](lang:dwarvish)` and language-named code fences.
 *
 * `rich` adds tables, `- [ ]` checklists and ~~strikethrough~~: only handouts and the Game Master's notes ask for it.
 * Loaded on demand (see LazyMarkdown) so the chat itself does not carry the parser.
 */
export default function MarkdownView({ text, rich = false }: { text: string; rich?: boolean }) {
  return (
    <div className="phone-md">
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
