import { Button, Callout, Flex, Text, TextArea } from '@radix-ui/themes';
import type { LoreOverview } from '@vtt-chat-app/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useNarrow } from '../../../hooks/useNarrow.js';
import { ApiError } from '../../../lib/api.js';
import {
  addLoreFile,
  addLorePaste,
  buildLabel,
  deleteLoreSource,
  loreOverview,
  startLoreBuild,
} from '../../../lib/phone/lore.js';
import { LoreRecord } from './LoreRecord.js';
import { LoreReviewPanel } from './LoreReviewPanel.js';
import { LoreSources } from './LoreSources.js';

const FILES =
  '.txt,.md,.markdown,.docx,.pdf,.png,.jpg,.jpeg,.gif,.webp,.m4a,.mp3,.wav,.ogg,.flac,.webm,.mp4';
/** How often to look again while the server is transcribing or building. */
const POLL_MS = 4000;

/**
 * Lore Import in the web app (the DM's alone). On a phone: sources and Build, with the review a tap away. In a wide
 * window: the same, with the review beside it.
 */
export function LoreScreen({ campaignId }: { campaignId: string }) {
  const narrow = useNarrow(899);
  const [data, setData] = useState<LoreOverview>();
  const [error, setError] = useState<string>();
  const [reviewing, setReviewing] = useState(false);
  const [pasting, setPasting] = useState<string>();
  const [added, setAdded] = useState<{ id: string; what: string }>();
  const [uploading, setUploading] = useState(0);
  /** Uploads that did not get through, kept so a recording is not lost to a bad signal. */
  const [unsent, setUnsent] = useState<File[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  const load = useCallback(
    () =>
      loreOverview(campaignId).then(setData, (e: unknown) =>
        setError(e instanceof ApiError ? e.message : 'Could not reach the server.'),
      ),
    [campaignId],
  );
  useEffect(() => void load(), [load]);

  const building = data?.build?.status === 'queued' || data?.build?.status === 'running';
  const working = building || data?.sources.some((s) => s.status === 'reading');
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [working, load]);

  const send = useCallback(
    async (files: readonly File[], what: string) => {
      setError(undefined);
      setAdded(undefined);
      setUploading((n) => n + files.length);
      for (const file of files) {
        try {
          const source = await addLoreFile(campaignId, file);
          setAdded({ id: source.id, what });
        } catch (e) {
          setUnsent((list) => [...list, file]);
          setError(
            e instanceof ApiError ? e.message : `Couldn't send ${file.name}. Check your signal.`,
          );
        }
        setUploading((n) => n - 1);
      }
      void load();
    },
    [campaignId, load],
  );
  const recorded = useCallback((file: File) => void send([file], 'Recording'), [send]);

  function picked(input: HTMLInputElement) {
    const files = [...(input.files ?? [])];
    input.value = '';
    if (files.length > 0) void send(files, files.length === 1 ? 'File' : 'Files');
  }

  async function paste() {
    setError(undefined);
    try {
      const { source } = await addLorePaste(campaignId, pasting ?? '');
      setPasting(undefined);
      setAdded({ id: source.id, what: 'Text' });
      void load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not reach the server.');
    }
  }

  async function undo() {
    if (!added) return;
    const { id } = added;
    setAdded(undefined);
    await deleteLoreSource(campaignId, id).catch(() => setError('Could not undo that.'));
    void load();
  }

  function retry() {
    const files = unsent;
    setUnsent([]);
    void send(files, 'File');
  }

  async function build() {
    setError(undefined);
    try {
      await startLoreBuild(campaignId);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not reach the server.');
    }
    void load();
  }

  const waiting = data?.waiting ?? 0;
  // A finished build or an answered suggestion changes what there is to review.
  const reviewRev = data?.build?.status === 'done' ? waiting : -1;

  if (narrow && reviewing)
    return (
      <Flex direction="column" gap="3">
        <Button
          variant="soft"
          color="gray"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => {
            setReviewing(false);
            void load();
          }}
        >
          Back to sources
        </Button>
        <LoreReviewPanel campaignId={campaignId} rev={reviewRev} />
      </Flex>
    );

  const action = buildLabel(data?.sources ?? [], data?.build ?? null);
  return (
    <div className="lore-page">
      <Flex direction="column" gap="4" className="lore-main">
        <LoreRecord onRecorded={recorded} />
        <div className="lore-add">
          <Button size="3" variant="soft" color="gray" onClick={() => fileInput.current?.click()}>
            Files
          </Button>
          <Button size="3" variant="soft" color="gray" onClick={() => photoInput.current?.click()}>
            Photo
          </Button>
          <Button size="3" variant="soft" color="gray" onClick={() => setPasting(pasting ?? '')}>
            Text
          </Button>
          <input
            ref={fileInput}
            type="file"
            hidden
            multiple
            accept={FILES}
            onChange={(e) => picked(e.currentTarget)}
          />
          <input
            ref={photoInput}
            type="file"
            hidden
            accept="image/png,image/jpeg,image/gif,image/webp"
            onChange={(e) => picked(e.currentTarget)}
          />
        </div>
        {pasting !== undefined && (
          <Flex direction="column" gap="2">
            <TextArea
              aria-label="Text to add"
              placeholder="Type or paste your notes"
              rows={6}
              autoFocus
              value={pasting}
              onChange={(e) => setPasting(e.target.value)}
            />
            <Flex gap="2">
              <Button onClick={() => void paste()}>Add</Button>
              <Button variant="soft" color="gray" onClick={() => setPasting(undefined)}>
                Cancel
              </Button>
            </Flex>
          </Flex>
        )}
        {uploading > 0 && (
          <Text size="2" color="gray" role="status" align="center">
            Sending…
          </Text>
        )}
        {added && (
          <Flex className="lore-added" align="center" justify="between" role="status">
            <Text size="2">{added.what} added</Text>
            <Button variant="ghost" onClick={() => void undo()}>
              Undo
            </Button>
          </Flex>
        )}
        {error && (
          <Callout.Root color="red" role="alert">
            <Callout.Text>{error}</Callout.Text>
          </Callout.Root>
        )}
        {unsent.length > 0 && (
          <Flex gap="2" justify="center">
            <Button variant="soft" onClick={retry}>
              Send {unsent.length === 1 ? unsent[0]!.name : `${unsent.length} files`} again
            </Button>
            <Button variant="soft" color="gray" onClick={() => setUnsent([])}>
              Discard
            </Button>
          </Flex>
        )}
        {data ? (
          <LoreSources
            campaignId={campaignId}
            sources={data.sources}
            onChanged={() => void load()}
          />
        ) : (
          !error && <Text color="gray">Loading…</Text>
        )}
        {data?.build?.status === 'failed' && (
          <Text size="2" color="red" align="center">
            The last build didn't finish. Try it again.
          </Text>
        )}
        {narrow && waiting > 0 && (
          <Button size="3" variant="soft" onClick={() => setReviewing(true)}>
            Review {waiting} suggestion{waiting === 1 ? '' : 's'}
          </Button>
        )}
        <Button size="3" disabled={!action.enabled} onClick={() => void build()}>
          {action.label}
        </Button>
      </Flex>
      {!narrow && (
        <aside className="lore-side" aria-label="Review">
          <LoreReviewPanel campaignId={campaignId} rev={reviewRev} onAnswered={() => void load()} />
        </aside>
      )}
    </div>
  );
}
