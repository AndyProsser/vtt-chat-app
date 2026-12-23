import { Tabs } from '@radix-ui/themes';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';

import { useAccount } from '../../hooks/useAccount.js';
import { useCampaignQuery } from '../../hooks/useCampaignQuery.js';
import { useJoinFeed } from '../../hooks/useJoinFeed.js';
import { useScrollEdges } from '../../hooks/useScrollEdges.js';
import { useTableFeed } from '../../hooks/useTableFeed.js';
import { campaignTabsFor } from '../../lib/campaignTabs.js';
import { pendingCount } from '../../lib/joinRequests.js';
import { notesRequestWaiting, watchNotesRequests } from '../../lib/notesRequest.js';
import { useJoinStore } from '../../lib/joinStore.js';
import { isDm } from '../../lib/tableModel.js';
import { useTableStore } from '../../lib/tableStore.js';
import type { GlossaryTerm, GmNotesData } from '../../types/index.js';
import { HeaderActions } from '../HeaderActions.js';
import { GlossaryTab } from '../notes/GlossaryTab.js';
import { LoreButton } from '../lore/LoreButton.js';
import { NotesPage } from '../notes/NotesPage.js';
import { CharacterSection } from '../settings/CharacterSection.js';
import { SessionsSection } from '../settings/SessionsSection.js';
import { GeneralSection } from './GeneralSection.js';
import { LeaveSection } from './LeaveSection.js';
import { ManageTab } from './ManageTab.js';
import { MapButton } from './MapButton.js';
import { RecallButton } from './RecallButton.js';

function NotesTab() {
  const notes = useCampaignQuery<GmNotesData>('gm/notes', ['lore.state']);
  return (
    <div className="vtt-settings-page vtt-notes-page">
      {notes.error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {notes.error}
        </div>
      )}
      {!notes.data && !notes.error && <span className="vtt-muted">Loading…</span>}
      {notes.data && <NotesPage data={notes.data} reload={notes.reload} />}
    </div>
  );
}

function GlossaryPane() {
  const glossary = useCampaignQuery<{ terms: GlossaryTerm[] }>('gm/glossary', []);
  return (
    <div className="vtt-settings-page">
      {glossary.error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {glossary.error}
        </div>
      )}
      {!glossary.data && !glossary.error && <span className="vtt-muted">Loading…</span>}
      {glossary.data && <GlossaryTab terms={glossary.data.terms} reload={glossary.reload} />}
    </div>
  );
}

/**
 * Everything about the campaign you are in, in one window: its details, your characters, the sessions, and for the
 * DM the invites and players, the notes and the glossary. It feeds its own table store, like the other windows.
 */
export function CampaignPanel({ embedded = false }: { embedded?: boolean }) {
  useTableFeed(!embedded);
  useJoinFeed(!embedded);
  const { status } = useAccount();
  const members = useTableStore((s) => s.members);
  const dm = isDm(members, status?.userId ?? null);
  const waiting = useJoinStore((s) => pendingCount(s.inbox));
  const tabs = useScrollEdges<HTMLDivElement>();
  // Recall asks for DM Notes at a heading: open on that tab, whether this window was open already or is just opening.
  const [tab, setTab] = useState(() => (notesRequestWaiting() ? 'notes' : 'general'));
  useEffect(() => watchNotesRequests(() => setTab('notes')), []);
  return (
    <Tabs.Root value={tab} onValueChange={setTab} className="vtt-notes-window">
      {dm && (
        // In a drop-down the button moves up beside pop-out; in its own window it sits at the top right.
        <div className="vtt-window-actions">
          <HeaderActions>
            <LoreButton />
            <RecallButton />
            <MapButton />
          </HeaderActions>
        </div>
      )}
      <div className="vtt-tabs-wrap">
        <Tabs.List ref={tabs.ref}>
          {campaignTabsFor(dm).map((t) => (
            <Tabs.Trigger key={t.id} value={t.id}>
              {t.label}
              {t.id === 'manage' && waiting > 0 && (
                <span className="vtt-tab-badge" aria-label={`${waiting} join requests waiting`}>
                  {waiting}
                </span>
              )}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {tabs.left && (
          <button
            type="button"
            className="vtt-tabs-more vtt-tabs-more-left"
            aria-label="Show earlier tabs"
            onClick={() => tabs.scrollBy(-1)}
          >
            <ChevronLeft size={14} />
          </button>
        )}
        {tabs.right && (
          <button
            type="button"
            className="vtt-tabs-more vtt-tabs-more-right"
            aria-label="Show more tabs"
            onClick={() => tabs.scrollBy(1)}
          >
            <ChevronRight size={14} />
          </button>
        )}
      </div>
      <Tabs.Content value="general">
        <div className="vtt-settings-page">
          <GeneralSection />
        </div>
      </Tabs.Content>
      {!dm && (
        <Tabs.Content value="characters">
          <div className="vtt-settings-page">
            <CharacterSection />
            <div className="vtt-leave-gap">
              <LeaveSection />
            </div>
          </div>
        </Tabs.Content>
      )}
      <Tabs.Content value="sessions">
        <div className="vtt-settings-page">
          <SessionsSection />
        </div>
      </Tabs.Content>
      {dm && (
        <>
          <Tabs.Content value="manage">
            <div className="vtt-settings-page">
              <ManageTab campaignId={status?.campaignId ?? null} />
            </div>
          </Tabs.Content>
          <Tabs.Content value="notes">
            <NotesTab />
          </Tabs.Content>
          <Tabs.Content value="glossary">
            <GlossaryPane />
          </Tabs.Content>
        </>
      )}
    </Tabs.Root>
  );
}
