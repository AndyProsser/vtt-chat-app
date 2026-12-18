import { Badge, Button, Dialog } from '@radix-ui/themes';
import type { LoreArchive, LoreBuildEntry, LoreBuildSource } from '@vtt-chat-app/shared';
import { Archive } from 'lucide-react';
import { useState } from 'react';

import { archiveNote, buildPill, buildWhen } from '../../lib/loreBuilds.js';
import { accountErrorMessage, campaignApi } from '../../lib/tauriBridge.js';
import { ToolButton } from '../ToolButton.js';

interface Props {
  archive: LoreArchive;
  /** Something was restored, moved or deleted: the overview and the archive are different now. */
  onChanged: () => void;
}

/** One call, with its failure shown rather than swallowed. */
function useAsk(onChanged: () => void) {
  const [error, setError] = useState<string>();
  async function ask(method: 'DELETE' | 'POST', path: string) {
    setError(undefined);
    try {
      await campaignApi(method, path);
    } catch (e) {
      setError(accountErrorMessage(e));
    }
    onChanged();
  }
  return { error, ask };
}

function File({ source, onChanged }: { source: LoreBuildSource; onChanged: () => void }) {
  const { error, ask } = useAsk(onChanged);
  const [asking, setAsking] = useState(false);
  const archived = source.archivedAt !== null;
  return (
    <div className="vtt-lore-file">
      <span className="vtt-lore-title" title={source.title}>
        {source.title}
      </span>
      <small className="vtt-muted">
        {archived ? archiveNote(source.deletesAt) : 'On the Transmute screen'}
      </small>
      {archived && (
        <span className="vtt-form-row">
          <Button
            size="1"
            variant="soft"
            onClick={() => void ask('POST', `lore/sources/${source.id}/restore`)}
          >
            Restore
          </Button>
          {(source.kind === 'image' || source.kind === 'pdf') && (
            <Button
              size="1"
              variant="soft"
              onClick={() => void ask('POST', `lore/sources/${source.id}/to-notes`)}
            >
              Move to Notes
            </Button>
          )}
          {asking ? (
            <Button
              size="1"
              color="red"
              onClick={() => void ask('DELETE', `lore/sources/${source.id}`)}
            >
              Delete for good?
            </Button>
          ) : (
            <Button size="1" variant="soft" color="red" onClick={() => setAsking(true)}>
              Delete
            </Button>
          )}
        </span>
      )}
      {error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {error}
        </div>
      )}
    </div>
  );
}

function Build({ build, onChanged }: { build: LoreBuildEntry; onChanged: () => void }) {
  const { error, ask } = useAsk(onChanged);
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const pill = buildPill(build);
  const active = build.status === 'queued' || build.status === 'running';
  return (
    <div className="vtt-lore-build">
      <button
        type="button"
        className="vtt-lore-build-head"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>
          {buildWhen(build.createdAt)}{' '}
          <small className="vtt-muted">
            {build.sources.length === 1 ? '1 file' : `${build.sources.length} files`}
          </small>
        </span>
        <Badge color={pill.color}>{pill.label}</Badge>
      </button>
      {open && (
        <div className="vtt-lore-build-body">
          {build.sources.map((s) => (
            <File key={s.id} source={s} onChanged={onChanged} />
          ))}
          <small className="vtt-muted">
            {active
              ? 'Cancelling stops it and drops what it has found.'
              : 'Deleting removes the suggestions still waiting from this transmutation. Its files go back to the Transmute screen.'}
          </small>
          {asking ? (
            <Button
              size="1"
              color="red"
              onClick={() => void ask('DELETE', `lore/builds/${build.id}`)}
            >
              Sure?
            </Button>
          ) : (
            <Button size="1" variant="soft" color="red" onClick={() => setAsking(true)}>
              {active ? 'Cancel transmutation' : 'Delete transmutation'}
            </Button>
          )}
          {error && (
            <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
              {error}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The way into the archive: every build so far with what is left to review from it, in a dialog. */
export function BuildsList({ archive, onChanged }: Props) {
  const { builds, sources } = archive;
  if (builds.length === 0 && sources.length === 0) return null;
  return (
    <Dialog.Root>
      <Dialog.Trigger>
        <ToolButton label="Transmutations and archive" text="Transmutations">
          <Archive size={13} />
        </ToolButton>
      </Dialog.Trigger>
      <Dialog.Content size="2" maxWidth="560px">
        <Dialog.Title size="3">Transmutations</Dialog.Title>
        <Dialog.Description size="1" color="gray">
          Each transmutation you ran, newest first. Reviewed files are archived and deleted by the
          server after a while.
        </Dialog.Description>
        <div className="vtt-lore-builds">
          {builds.map((b) => (
            <Build key={b.id} build={b} onChanged={onChanged} />
          ))}
          {sources.length > 0 && <small className="vtt-muted">Earlier archived files</small>}
          {[...sources].reverse().map((s) => (
            <File key={s.id} source={s} onChanged={onChanged} />
          ))}
        </div>
        <div className="vtt-form-row vtt-lore-close">
          <Dialog.Close>
            <Button size="1" variant="soft" color="gray">
              Close
            </Button>
          </Dialog.Close>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  );
}
