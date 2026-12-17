import { useCampaignQuery } from '../../hooks/useCampaignQuery.js';
import type { GmNotesData } from '../../types/index.js';
import { SourcesTray } from './SourcesTray.js';

/** Lore Import in its own window: the sources, Build, the builds list and the suggestions waiting. */
export function LorePanel() {
  const notes = useCampaignQuery<GmNotesData>('gm/notes', ['lore.state']);
  return <SourcesTray maxFileBytes={notes.data?.maxFileBytes} />;
}
