import { serverAtLeast } from '@vtt-chat-app/shared';
import { useState } from 'react';

import { useLore } from '../../hooks/useLore.js';
import { useServerFeatures } from '../../hooks/useServerFeatures.js';
import { useVersionCheck } from '../../hooks/useVersionCheck.js';
import { accountErrorMessage, campaignApi } from '../../lib/tauriBridge.js';
import { BuildsList } from './BuildsList.js';
import { AddSource } from './AddSource.js';
import { BuildButton } from './BuildButton.js';
import { Narrate } from './Narrate.js';
import { ReviewList } from './ReviewList.js';
import { SourceRow } from './SourceRow.js';

function Tray({ onNotesChanged, maxFileBytes }: Required<Props>) {
  const { overview, archive, reload, build, error } = useLore();
  const [removeError, setRemoveError] = useState<string>();

  const remove = (id: string) => ask('DELETE', `lore/sources/${id}`);
  const readAgain = (id: string) => ask('POST', `lore/sources/${id}/read`);

  async function ask(method: 'DELETE' | 'POST', path: string) {
    setRemoveError(undefined);
    try {
      await campaignApi(method, path);
    } catch (e) {
      setRemoveError(accountErrorMessage(e));
    }
    reload();
  }

  const problem = removeError ?? error;
  return (
    <aside className="vtt-lore" aria-label="Lore Import">
      <b className="vtt-head">Lore Import</b>
      <span className="vtt-muted">
        Bring in what you already have. Build sorts it into your notes and memory, and asks before
        changing anything.
      </span>
      {overview?.sources.map((s) => (
        <SourceRow
          key={s.id}
          source={s}
          onRemove={() => void remove(s.id)}
          onReadAgain={() => void readAgain(s.id)}
          onChanged={reload}
        />
      ))}
      <BuildsList archive={archive} onChanged={reload} />
      {overview && (
        <ReviewList
          waiting={overview.waiting}
          onChanged={() => {
            reload();
            onNotesChanged();
          }}
          onBuildAgain={() => void build()}
        />
      )}
      <AddSource onAdded={reload} />
      <Narrate maxFileBytes={maxFileBytes} onAdded={reload} />
      {overview && overview.sources.length > 0 && (
        <BuildButton overview={overview} onBuild={() => void build()} />
      )}
      {problem && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {problem}
        </div>
      )}
    </aside>
  );
}

/** Lore Import's sources, beside the DM's notes. Gone entirely on a server without AI or older than 0.9.1. */
interface Props {
  onNotesChanged?: () => void;
  /** The server's largest file, so a recording stops itself before it is too big to add. */
  maxFileBytes?: number;
}

export function SourcesTray({
  onNotesChanged = () => undefined,
  maxFileBytes = 100 * 1024 * 1024,
}: Props) {
  const { ai } = useServerFeatures();
  const check = useVersionCheck();
  if (!ai || !serverAtLeast(check?.serverVersion, '0.9.1')) return null;
  return <Tray onNotesChanged={onNotesChanged} maxFileBytes={maxFileBytes} />;
}
