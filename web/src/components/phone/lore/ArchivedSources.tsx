import { Badge, Button, Flex, Text } from '@radix-ui/themes';
import type { LoreArchivedSource } from '@vtt-chat-app/shared';
import { Icon } from '@vtt-chat-app/ui-kit';
import { useState } from 'react';

import { useConfirmClick } from '../../../hooks/useConfirmClick.js';
import { ApiError } from '../../../lib/api.js';
import {
  archiveNote,
  deleteLoreSource,
  moveLoreToNotes,
  restoreLoreSource,
} from '../../../lib/phone/lore.js';

/**
 * Sources that have been built and reviewed: out of the Build screen's way, still the DM's, and deleted by the server
 * some days later. Folded away until asked for. A picture or a PDF can be moved to Notes before then.
 */
export function ArchivedSources({
  campaignId,
  sources,
  onChanged,
}: {
  campaignId: string;
  sources: readonly LoreArchivedSource[];
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  if (sources.length === 0) return null;
  return (
    <section className="lore-archive" aria-label="Archived sources">
      <button
        type="button"
        className="lore-source lore-archive-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="lore-source-title">Archived</span>
        <Flex align="center" gap="2">
          <Badge color="gray">{sources.length}</Badge>
          <Icon name="chevronDown" size={18} />
        </Flex>
      </button>
      {open && (
        <ul className="lore-sources">
          {[...sources].reverse().map((s) => (
            <ArchivedRow key={s.id} campaignId={campaignId} source={s} onChanged={onChanged} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ArchivedRow({
  campaignId,
  source,
  onChanged,
}: {
  campaignId: string;
  source: LoreArchivedSource;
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
  return (
    <li className="lore-archived">
      <div className="lore-source-title">{source.title}</div>
      <Text size="1" color="gray" as="div">
        {archiveNote(source.deletesAt)}
      </Text>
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
      {error && (
        <Text size="2" color="red" role="alert">
          {error}
        </Text>
      )}
    </li>
  );
}
