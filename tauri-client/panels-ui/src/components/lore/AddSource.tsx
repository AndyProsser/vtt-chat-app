import { Button, TextArea, TextField } from '@radix-ui/themes';
import { LORE_PASTE_MAX } from '@vtt-chat-app/shared';
import { useRef, useState } from 'react';

import { fileToBase64 } from '../../lib/handoutTools.js';
import { accountErrorMessage, campaignApi, loreUpload } from '../../lib/tauriBridge.js';

/** Add files or paste text into Lore Import. */
export function AddSource({ onAdded }: { onAdded: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [pasting, setPasting] = useState(false);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function attempt(work: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (e) {
      setError(accountErrorMessage(e));
    } finally {
      setBusy(false);
      onAdded();
    }
  }

  function add(list: FileList | null) {
    const picked = [...(list ?? [])];
    if (input.current) input.current.value = '';
    void attempt(async () => {
      for (const file of picked) await loreUpload(file.name, await fileToBase64(file));
    });
  }

  function paste() {
    void attempt(async () => {
      await campaignApi('POST', 'lore/sources', { title: title.trim() || 'Pasted text', text });
      setTitle('');
      setText('');
      setPasting(false);
    });
  }

  return (
    <div className="vtt-lore-add">
      {pasting ? (
        <form
          className="vtt-lore-paste"
          onSubmit={(e) => {
            e.preventDefault();
            paste();
          }}
        >
          <TextField.Root
            size="1"
            aria-label="Title"
            placeholder="Title (optional)"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
          />
          <TextArea
            size="1"
            aria-label="Text"
            placeholder="Paste your notes about the world…"
            value={text}
            maxLength={LORE_PASTE_MAX}
            rows={8}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="vtt-form-row">
            <Button size="1" type="submit" loading={busy} disabled={text.trim() === ''}>
              Add
            </Button>
            <Button
              size="1"
              type="button"
              variant="soft"
              color="gray"
              onClick={() => setPasting(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="vtt-lore-add-row">
          <Button
            size="2"
            variant="soft"
            color="gray"
            loading={busy}
            onClick={() => input.current?.click()}
          >
            Add files
          </Button>
          <Button size="2" variant="soft" color="gray" onClick={() => setPasting(true)}>
            Paste text
          </Button>
        </div>
      )}
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept=".txt,.md,.markdown,.docx,.pdf,.png,.jpg,.jpeg,.gif,.webp,.m4a,.mp3,.wav,.ogg,.flac,.webm,.mp4,text/plain,text/markdown"
        onChange={(e) => add(e.target.files)}
      />
      {error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {error}
        </div>
      )}
    </div>
  );
}
