import { Button, Callout, Flex, IconButton, Text, TextArea } from '@radix-ui/themes';
import type { LoreArchive, LoreOverview } from '@vtt-chat-app/shared';
import { Icon } from '@vtt-chat-app/ui-kit';
import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError } from '../../../lib/api.js';
import {
  addLoreFile,
  addLorePaste,
  buildLabel,
  deleteLoreSource,
  loreArchive,
  loreOverview,
  startLoreBuild,
} from '../../../lib/phone/lore.js';
import { LoreRecord } from './LoreRecord.js';
import { LoreReviewPanel } from './LoreReviewPanel.js';
import { SubScreen } from '../SubScreen.js';
import { LoreBuilds } from './LoreBuilds.js';
import { LoreSources } from './LoreSources.js';

const FILES =
  '.txt,.md,.markdown,.docx,.pdf,.png,.jpg,.jpeg,.gif,.webp,.m4a,.mp3,.wav,.ogg,.flac,.webm,.mp4';
/** How often to look again while the server is transcribing or building. */
const POLL_MS = 4000;

/**
 * Lore Import in the web app (the DM's alone), laid out as the phone has it in every window: record and add at the top,
 * the sources in a list that scrolls, Build pinned below. The suggestions are a page of their own, opened from the
 * button by the title, which counts how many are waiting.
 */
export function LoreScreen({ campaignId, onBack }: { campaignId: string; onBack: () => void }) {
  const [reviewing, setReviewing] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [data, setData] = useState<LoreOverview>();
  const [error, setError] = useState<string>();
  const [pasting, setPasting] = useState<string>();
  const [added, setAdded] = useState<{ id: string; what: string }>();
  const [uploading, setUploading] = useState(0);
  /** Uploads that did not get through, kept so a recording is not lost to a bad signal. */
  const [unsent, setUnsent] = useState<File[]>([]);
  const [archive, setArchive] = useState<LoreArchive>({ builds: [], sources: [] });
  const fileInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  const load = useCallback(
    () =>
      Promise.all([
        loreOverview(campaignId),
        // A server that has no archive yet answers this with an error: show no archive, not a broken page.
        loreArchive(campaignId).catch((): LoreArchive => ({ builds: [], sources: [] })),
      ]).then(
        ([overview, listed]) => {
          setData(overview);
          setArchive(listed);
        },
        (e: unknown) => setError(e instanceof ApiError ? e.message : 'Could not reach the server.'),
      ),
    [campaignId],
  );
  // Also on coming back from the review, which changes how many are waiting.
  useEffect(() => void load(), [load, reviewing, archiveOpen]);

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

  if (reviewing)
    return (
      <SubScreen title="Review" onBack={() => setReviewing(false)}>
        <LoreReviewPanel campaignId={campaignId} rev={reviewRev} />
      </SubScreen>
    );

  if (archiveOpen)
    return (
      <SubScreen title="Transmutations" onBack={() => setArchiveOpen(false)}>
        <LoreBuilds campaignId={campaignId} archive={archive} onChanged={() => void load()} />
      </SubScreen>
    );

  const action = buildLabel(data?.sources ?? [], data?.build ?? null);
  const reviewButton = (
    <span className="lore-review-button">
      <IconButton
        size="3"
        variant="soft"
        aria-label={waiting > 0 ? `Review suggestions (${waiting})` : 'Review suggestions'}
        disabled={waiting === 0}
        onClick={() => setReviewing(true)}
      >
        <Icon name="listChecks" size={22} />
      </IconButton>
      {waiting > 0 && (
        <span className="lore-review-count" aria-hidden="true">
          {waiting}
        </span>
      )}
    </span>
  );
  const archiveButton =
    archive.builds.length + archive.sources.length > 0 ? (
      <IconButton
        size="3"
        variant="soft"
        color="gray"
        aria-label="Transmutations and archive"
        onClick={() => setArchiveOpen(true)}
      >
        <Icon name="archive" size={22} />
      </IconButton>
    ) : null;
  return (
    <SubScreen
      title="Lore import"
      onBack={onBack}
      actions={
        <>
          {archiveButton}
          {reviewButton}
        </>
      }
      fill
    >
      <div className="lore-page">
        <Flex direction="column" gap="3" className="lore-top">
          <LoreRecord onRecorded={recorded} />
          <div className="lore-add">
            <Button size="3" variant="soft" color="gray" onClick={() => fileInput.current?.click()}>
              Files
            </Button>
            <Button
              size="3"
              variant="soft"
              color="gray"
              onClick={() => photoInput.current?.click()}
            >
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
        </Flex>
        <div className="lore-list">
          {data ? (
            <>
              <LoreSources
                campaignId={campaignId}
                sources={data.sources}
                onChanged={() => void load()}
              />
            </>
          ) : (
            !error && <Text color="gray">Loading…</Text>
          )}
        </div>
        <Flex direction="column" gap="2" className="lore-bottom">
          {data?.build?.status === 'failed' && (
            <Text size="2" color="red" align="center">
              The last transmutation didn't finish. Try it again.
            </Text>
          )}
          <Button size="3" disabled={!action.enabled} onClick={() => void build()}>
            {action.label}
          </Button>
        </Flex>
      </div>
    </SubScreen>
  );
}
