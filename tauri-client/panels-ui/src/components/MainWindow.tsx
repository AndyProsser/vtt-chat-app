import { AsideBanner } from './AsideBanner.js';
import { AsideEffectsOff } from './AsideEffectsOff.js';
import { MuteAskNotice } from './MuteAskNotice.js';
import { MuteRequestNotice } from './MuteRequestNotice.js';
import { useEffect } from 'react';

import { useAccount } from '../hooks/useAccount.js';
import { usePanelBridge } from '../hooks/usePanelBridge.js';
import { useActivityFeed } from '../hooks/useActivityFeed.js';
import { useMarkRead } from '../hooks/useMarkRead.js';
import { useServerLink } from '../hooks/useServerLink.js';
import { useCampaignUpdates } from '../hooks/useCampaignUpdates.js';
import { useJoinFeed } from '../hooks/useJoinFeed.js';
import { useTableFeed } from '../hooks/useTableFeed.js';
import { gateState } from '../lib/gate.js';
import { readMonitorPref } from '../lib/monitorPref.js';
import { usePanelHost } from '../lib/panelHost.js';
import { soundboardMonitorSet } from '../lib/tauriBridge.js';
import { isDm } from '../lib/tableModel.js';
import { useTableStore } from '../lib/tableStore.js';
import { AvatarRail } from './AvatarRail.js';
import { ChatView } from './ChatView.js';
import { BottomBar } from './BottomBar.js';
import { SoundDrawer } from './deck/SoundDrawer.js';
import { HandoutDialog } from './HandoutDialog.js';
import { SignInGate } from './SignInGate.js';
import { TableNoticeBanners } from './TableNoticeBanners.js';
import { TopBar } from './TopBar.js';
import { JoinNotice } from './JoinNotice.js';
import { ServerDownBanner } from './ServerDownBanner.js';
import { UpdateBanner } from './UpdateBanner.js';
import { UpdateRequiredModal } from './UpdateRequiredModal.js';

/** The one window used during play. It is the sign-in screen until there is a table to show. */
export function MainWindow() {
  const { status } = useAccount();
  const gate = gateState(status);
  if (gate === 'loading') return <div className="vtt-main" aria-busy="true" />;
  return (
    <>
      {gate !== 'ready' ? (
        <SignInGate />
      ) : (
        <Table key={status?.campaignId ?? ''} selfId={status?.userId ?? null} />
      )}
      <UpdateRequiredModal />
    </>
  );
}

const NO_TABLES: never[] = [];

function Table({ selfId }: { selfId: string | null }) {
  usePanelBridge();
  useServerLink();
  useTableFeed();
  useJoinFeed();
  useCampaignUpdates();
  const { status: account } = useAccount();
  useActivityFeed(account?.campaigns ?? NO_TABLES, account?.campaignId ?? null);
  useMarkRead(account?.campaignId ?? null);
  const members = useTableStore((s) => s.members);
  const dm = isDm(members, selfId);
  const drawer = usePanelHost((s) => s.effectsOpen);
  const setDrawer = usePanelHost((s) => s.setEffectsOpen);
  // Each table starts with the drawer shut.
  useEffect(() => () => setDrawer(false), [setDrawer]);
  // Tell the sound engine whether this DM wants to hear effects locally (their saved choice).
  useEffect(() => {
    void soundboardMonitorSet(readMonitorPref()).catch(() => undefined);
  }, []);
  return (
    <div className="vtt-main">
      <TopBar dm={dm} effectsOpen={drawer} onToggleEffects={() => setDrawer(!drawer)} />
      <ServerDownBanner />
      <UpdateBanner />
      <JoinNotice />
      <div className="vtt-body">
        <AvatarRail dm={dm} selfId={selfId} />
        <div className="vtt-chat-col">
          <TableNoticeBanners dm={dm} />
          <AsideBanner selfId={selfId} />
          <MuteRequestNotice />
          {dm && <MuteAskNotice />}
          {dm && <AsideEffectsOff selfId={selfId} />}
          {dm && drawer && (
            <aside className="vtt-drawer" aria-label="Sound effects">
              <SoundDrawer />
            </aside>
          )}
          <ChatView selfId={selfId} />
        </div>
      </div>
      <BottomBar selfId={selfId} role={dm ? 'dm' : 'player'} />
      <HandoutDialog />
    </div>
  );
}
