import { Badge, Button, Flex, Text } from '@radix-ui/themes';
import type {
  LoreArchive,
  LoreArchivedSource,
  LoreBuildEntry,
  LoreBuildSource,
} from '@vtt-chat-app/shared';
import { Icon } from '@vtt-chat-app/ui-kit';
import { useState } from 'react';

import { useConfirmClick } from '../../../hooks/useConfirmClick.js';
import { ApiError } from '../../../lib/api.js';
import {
  archiveNote,
  buildPill,
  buildWhen,
  deleteLoreBuild,
  deleteLoreSource,
  moveLoreToNotes,
  restoreLoreSource,
} from '../../../lib/phone/lore.js';

/**
 * The archive: every build Lore Import has run (newest first), with how much of what it suggested is still to review.
 * A build opens to the files it read, which can be restored, moved to Notes or deleted; deleting the build takes its
 * waiting suggestions with it and sends its files back to the Build screen.
 */
export function LoreBuilds({
  campaignId,
  archive,
  onChanged,
}: {
  campaignId: string;
  archive: LoreArchive;
  onChanged: () => void;
}) {
  const { builds, sources } = archive;
  if (builds.length === 0 && sources.length === 0)
    return (
      <Text color="gray" align="center" as="p">
        Nothing here yet. Each transmutation you run is listed here.
      </Text>
    );
  return (
    <div className="lore-builds">
      {builds.length > 0 && (
        <ul className="lore-sources">
          {builds.map((b) => (
            <BuildRow key={b.id} campaignId={campaignId} build={b} onChanged={onChanged} />
          ))}
        </ul>
      )}
      {sources.length > 0 && (
        <>
          <Text size="2" color="gray" as="p" className="lore-builds-heading">
            Earlier archived files
          </Text>
          <ul className="lore-sources">
            {[...sources].reverse().map((s) => (
              <FileRow key={s.id} campaignId={campaignId} source={s} onChanged={onChanged} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function BuildRow({
  campaignId,
  build,
  onChanged,
}: {
  campaignId: string;
  build: LoreBuildEntry;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const active = build.status === 'queued' || build.status === 'running';
  const pill = buildPill(build);
  const remove = useConfirmClick(async () => {
    try {
      await deleteLoreBuild(campaignId, build.id);
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not reach the server.');
    }
  });
  return (
    <li className="lore-build">
      <button
        type="button"
        className="lore-source lore-build-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>
          <span className="lore-source-title">{buildWhen(build.createdAt)}</span>
          <Text size="1" color="gray" as="div">
            {build.sources.length === 1 ? '1 file' : `${build.sources.length} files`}
          </Text>
        </span>
        <Flex align="center" gap="2">
          <Badge color={pill.color}>{pill.label}</Badge>
          <Icon name="chevronDown" size={18} />
        </Flex>
      </button>
      {open && (
        <div className="lore-build-body">
          <ul className="lore-sources">
            {build.sources.map((s) => (
              <FileRow key={s.id} campaignId={campaignId} source={s} onChanged={onChanged} />
            ))}
          </ul>
          <Text size="1" color="gray" as="p">
            {active
              ? 'Cancelling stops it and drops what it has found.'
              : 'Deleting this transmutation removes the suggestions still waiting from it. Its files go back to the Transmute screen.'}
          </Text>
          <Button variant="soft" color="red" onClick={remove.press}>
            {remove.armed
              ? 'Press again to confirm'
              : active
                ? 'Cancel transmutation'
                : 'Delete transmutation'}
          </Button>
          {error && (
            <Text size="2" color="red" role="alert">
              {error}
            </Text>
          )}
        </div>
      )}
    </li>
  );
}

/** A file a build read: in the archive (with what can be done to it), or still on the Build screen. */
function FileRow({
  campaignId,
  source,
  onChanged,
}: {
  campaignId: string;
  source: LoreBuildSource | LoreArchivedSource;
  onChanged: () => void;
}) {
  const [error, setError] = useState<string>();
  async function run(call: () => Promise<unknown>) {
    setError(undefined);
    try {
      await call();
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not reach the server.');
    }
  }
  const remove = useConfirmClick(() => run(() => deleteLoreSource(campaignId, source.id)));
  const archived = source.archivedAt !== null;
  return (
    <li className="lore-archived">
      <div className="lore-source-title">{source.title}</div>
      <Text size="1" color="gray" as="div">
        {archived ? archiveNote(source.deletesAt) : 'On the Transmute screen'}
      </Text>
      {archived && (
        <Flex gap="2" wrap="wrap" mt="2">
          <Button
            variant="soft"
            onClick={() => void run(() => restoreLoreSource(campaignId, source.id))}
          >
            Restore
          </Button>
          {(source.kind === 'image' || source.kind === 'pdf') && (
            <Button
              variant="soft"
              onClick={() => void run(() => moveLoreToNotes(campaignId, source.id))}
            >
              Move to Notes
            </Button>
          )}
          <Button variant="soft" color="red" onClick={remove.press}>
            {remove.armed ? 'Press again to delete' : 'Delete'}
          </Button>
        </Flex>
      )}
      {error && (
        <Text size="2" color="red" role="alert">
          {error}
        </Text>
      )}
    </li>
  );
}
