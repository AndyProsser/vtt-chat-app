import { Badge, Button, DropdownMenu, Flex, Heading, Spinner, Text } from '@radix-ui/themes';
import { Fragment, type ReactNode, useCallback, useEffect, useState } from 'react';

import { Icon } from '@vtt-chat-app/ui-kit';
import { TABS } from '../../consts/phone.js';
import { useLiveChat } from '../../hooks/useLiveChat.js';
import { useTypingOnTouch } from '../../hooks/useTypingOnTouch.js';
import { takeHandoffToken } from '../../lib/handoff.js';
import { appPromoHref } from '../../lib/phone/promo.js';
import { isMobile } from '../../lib/platform.js';
import {
  campaigns,
  handouts,
  joinRequests,
  me,
  recordings,
  redeemCode,
} from '../../lib/phone/phoneApi.js';
import { unreadHandoutCount } from '../../lib/phone/handoutReads.js';
import { unreadCount } from '../../lib/phone/sessionReads.js';
import { type Tab, usePhoneStore } from '../../lib/phone/phoneStore.js';
import { forgetLegacyToken, saveCampaign, savedCampaign } from '../../lib/phone/storage.js';
import { markSignedIn, markSignedOut, signOut as endSession } from '../../lib/session.js';
import { SiteHeader } from '../SiteHeader.js';
import { pendingIds } from '../../lib/phone/joinRequests.js';
import { campaignMenu, type MenuScreen } from '../../lib/phone/menu.js';
import { InvitesAndRequests } from './InvitesAndRequests.js';
import { TableSwitcher } from './TableSwitcher.js';
import { DecisionBanner } from './DecisionBanner.js';
import { CharactersScreen } from './CharactersScreen.js';
import { activityText, totalShown } from '@vtt-chat-app/shared';
import { ChatTab } from './ChatTab.js';
import { NotificationsScreen } from './NotificationsScreen.js';
import { InstallHint } from './InstallHint.js';
import { HandoutsTab } from './HandoutsTab.js';
import { HistoryTab } from './HistoryTab.js';
import { InventoryTab } from './InventoryTab.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useRefreshWhileVisible } from '../../hooks/useRefreshWhileVisible.js';
import { useUnconfirmed } from '../../hooks/useUnconfirmed.js';
import { CampaignInfoScreen } from './CampaignInfoScreen.js';
import { GmNotesScreen } from './GmNotesScreen.js';
import { LoreScreen } from './lore/LoreScreen.js';
import { serverHasAi } from '../../lib/phone/lore.js';
import { WelcomeScreen } from './WelcomeScreen.js';
import { SessionsTab } from './SessionsTab.js';
import { SignIn } from './SignIn.js';
import { BackButton } from '../BackButton.js';

type Boot = 'checking' | 'ready';

/** The phone app: sign in, choose a table, then four tabs. */
/** How often the tab bar's unread count looks again while the page is in view (sessions read on another device). */
const UNREAD_REFRESH_MS = 60_000;

export function PhoneApp() {
  const authed = usePhoneStore((s) => s.authed);
  const campaignId = usePhoneStore((s) => s.campaignId);
  const list = usePhoneStore((s) => s.campaigns);
  const [boot, setBoot] = useState<Boot>('checking');
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [pending, setPending] = useState<{ userId?: string }>();

  // The session is the browser's HttpOnly cookie, already set by whichever sign-in got us here.
  const enter = useCallback(async (userId?: string) => {
    const store = usePhoneStore.getState();
    const id = userId ?? (await me()).user.id;
    store.signedIn(id);
    markSignedIn();
    const mine = await campaigns();
    store.setCampaigns(mine);
    const wanted = savedCampaign();
    const pick = mine.find((c) => c.id === wanted) ?? (mine.length === 1 ? mine[0] : undefined);
    if (pick) store.pickCampaign(pick.id);
  }, []);

  useEffect(() => {
    forgetLegacyToken();
    // Hand-off from the landing page: `/app#connect=<single-use token>`. Removed from the address bar
    // first, redeemed once, never logged or stored; the response sets the session cookie.
    const link = takeHandoffToken();
    if (link !== undefined) {
      redeemCode(link)
        .then(async (res) => {
          if (!res.signedIn) throw new Error('no session');
          const userId = res.user?.id;
          if (res.needsConsent) {
            setPending(userId ? { userId } : {});
            return;
          }
          await enter(userId).catch(() =>
            setError('Signed in, but could not load your campaigns.'),
          );
        })
        .catch(() => {
          setNotice('That sign-in link has expired or was already used. Please sign in here.');
        })
        .finally(() => setBoot('ready'));
      return;
    }
    // Returning visit: a good cookie is the normal case, so go straight in (this call also slides it).
    enter()
      .catch(() => {
        // No cookie, or it expired or was revoked (or the server is unreachable): the sign-in screen.
        usePhoneStore.getState().signedOut();
      })
      .finally(() => setBoot('ready'));
  }, [enter]);

  // The server ended this sign-in (expired, or signed out on another device): no logout call, just the sign-in
  // screen with a reason.
  const sessionEnded = useCallback(() => {
    markSignedOut();
    usePhoneStore.getState().signedOut();
    setNotice('Your session ended. Sign in again.');
  }, []);

  // Waits for the server (a few seconds at most) before flipping to the sign-in screen; if the server refuses,
  // the cookie is still good, so stay signed in and say so.
  const signOut = useCallback(() => {
    setError(undefined);
    void endSession().then((result) => {
      if (!result.ok) {
        setError(result.message);
        return;
      }
      saveCampaign(undefined);
      usePhoneStore.getState().signedOut();
    });
  }, []);

  if (boot === 'checking') {
    return (
      <Frame>
        <Flex justify="center" p="6">
          <Spinner size="3" />
        </Flex>
      </Frame>
    );
  }
  if (!authed) {
    return (
      <Frame>
        <SignIn
          {...(notice ? { notice } : {})}
          {...(pending ? { initialPending: pending } : {})}
          onSignedIn={(userId) => {
            setError(undefined);
            setNotice(undefined);
            enter(userId).catch(() => setError('Signed in, but could not load your campaigns.'));
          }}
        />
      </Frame>
    );
  }
  if (!campaignId) {
    return (
      <Frame>
        <Flex direction="column" gap="3" className="phone-pad">
          <DecisionBanner />
          <Heading size="6">Choose a table</Heading>
          <TableSwitcher
            campaigns={list}
            onPick={(id) => {
              saveCampaign(id);
              usePhoneStore.getState().pickCampaign(id);
            }}
          />
        </Flex>
        <Flex justify="center" p="3">
          <Button variant="ghost" onClick={signOut}>
            Sign out
          </Button>
        </Flex>
        {error && <Text color="red">{error}</Text>}
      </Frame>
    );
  }
  return (
    <>
      {error && (
        <div
          role="alert"
          style={{
            position: 'fixed',
            top: 8,
            left: 16,
            right: 16,
            zIndex: 50,
            padding: '8px 12px',
            borderRadius: 'var(--radius-3)',
            background: 'var(--red-3)',
            color: 'var(--red-11)',
          }}
        >
          {error}
        </div>
      )}
      <Shell campaignId={campaignId} onSignOut={signOut} onSessionEnded={sessionEnded} />
    </>
  );
}

function Shell({
  campaignId,
  onSignOut,
  onSessionEnded,
}: {
  campaignId: string;
  onSignOut: () => void;
  onSessionEnded: () => void;
}) {
  const tab = usePhoneStore((s) => s.tab);
  const unread = usePhoneStore((s) => s.unread);
  const toConfirm = useUnconfirmed(campaignId);
  const readsRev = usePhoneStore((s) => s.readsRev);
  const sessionsRev = usePhoneStore((s) => s.sessionsRev);
  // Sessions read on another device (the desktop app) send no live signal, so look again when the page is in view.
  const [looks, setLooks] = useState(0);
  useRefreshWhileVisible(() => setLooks((n) => n + 1), UNREAD_REFRESH_MS);
  const unreadSessions = unreadCount(
    useLoad(() => recordings(campaignId), `${campaignId}:${readsRev}:${sessionsRev}:${looks}`)
      .data ?? [],
  );
  // Handouts not read yet (a player's; the server calls the DM's read). Looks again when a handout is shown or read.
  const handoutsRev = usePhoneStore((s) => s.handoutsRev);
  const unreadHandouts = unreadHandoutCount(
    useLoad(() => handouts(campaignId), `${campaignId}:${handoutsRev}:${readsRev}:${looks}`).data ??
      [],
  );
  const live = usePhoneStore((s) => s.live);
  const allTables = usePhoneStore((s) => s.campaigns);
  const campaign = usePhoneStore((s) => s.campaigns.find((c) => c.id === campaignId));
  const say = useLiveChat(campaignId, onSessionEnded);
  const isDm = campaign?.role === 'dm';
  const [ai, setAi] = useState(false);
  useEffect(() => {
    if (isDm) void serverHasAi().then(setAi);
  }, [isDm]);
  const pending = usePhoneStore((s) => s.joinPending.length);
  const [screen, setScreen] = useState<'switch' | 'notifications' | MenuScreen>();
  const [reviewing, setReviewing] = useState(false);
  useEffect(() => {
    if (screen !== 'lore') setReviewing(false);
  }, [screen]);
  const activity = usePhoneStore((s) => s.activity);
  const level = usePhoneStore((s) => s.level);
  const elsewhere = totalShown(activity, level, campaignId ?? null);
  // Opening the table list reads it again, so its counts are the server's, not what this page remembers.
  useEffect(() => {
    if (screen !== 'switch') return;
    campaigns()
      .then((list) => usePhoneStore.getState().setCampaigns(list))
      .catch(() => undefined);
  }, [screen]);
  // The DM changed the name, description or storyteller (a live frame): read the list again.
  const campaignRev = usePhoneStore((s) => s.campaignRev);
  useEffect(() => {
    if (campaignRev === 0) return;
    campaigns()
      .then((mine) => usePhoneStore.getState().setCampaigns(mine))
      .catch(() => undefined);
  }, [campaignRev]);

  // A DM's pending count: loaded once here, then kept by live `join.request` frames.
  useEffect(() => {
    if (!isDm) return;
    let current = true;
    joinRequests(campaignId)
      .then((res) => {
        if (current) usePhoneStore.getState().setJoinPending(pendingIds(res.requests));
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [campaignId, isDm]);
  const typing = useTypingOnTouch();
  // Another table has its own screens.
  useEffect(() => setScreen(undefined), [campaignId]);
  return (
    <div className="phone-page phone-page-app">
      <div
        className="phone-shell"
        data-typing={typing ? '' : undefined}
        data-wide={screen === 'lore' ? '' : undefined}
      >
        <header className="phone-header">
          <div className="phone-header-row">
            <a className="site-brand" href="/">
              <img src="/app-icon-192.png" alt="" width="36" height="36" />
              VTT Chat
            </a>
            <div className="phone-header-actions">
              <a
                className="phone-promo"
                href={appPromoHref(isMobile(navigator.userAgent, navigator.maxTouchPoints))}
                aria-label="Get the full app"
              >
                <svg
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3" y="4" width="18" height="12" rx="2" />
                  <path d="M8 20h8M12 16v4" />
                </svg>
                <span className="phone-promo-text">Get the app</span>
              </a>
              <DropdownMenu.Root>
                <DropdownMenu.Trigger>
                  <button
                    type="button"
                    className="phone-burger"
                    aria-label={pending > 0 ? `Menu, ${pending} join requests waiting` : 'Menu'}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="22"
                      height="22"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      aria-hidden="true"
                    >
                      <path d="M4 7h16M4 12h16M4 17h16" />
                    </svg>
                    {isDm && pending > 0 && (
                      <span className="phone-burger-dot" aria-hidden="true" />
                    )}
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Content align="end">
                  {campaignMenu(campaign?.role ?? 'player', pending, ai).map((group) => (
                    <Fragment key={group[0]?.id}>
                      {group.map((entry) => (
                        <DropdownMenu.Item key={entry.id} onSelect={() => setScreen(entry.id)}>
                          {entry.label}
                          {entry.badge !== undefined && (
                            <Badge color="violet" variant="solid" radius="full" ml="2">
                              {entry.badge}
                            </Badge>
                          )}
                        </DropdownMenu.Item>
                      ))}
                      <DropdownMenu.Separator />
                    </Fragment>
                  ))}
                  <DropdownMenu.Item asChild>
                    <a href="/">Home</a>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item asChild>
                    <a href="/account">Account</a>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onSelect={() => setScreen('notifications')}>
                    Notifications
                  </DropdownMenu.Item>
                  <DropdownMenu.Item asChild>
                    <a href="/download">Download</a>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item asChild>
                    <a href={`/help?role=${campaign?.role ?? 'player'}`}>Help</a>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item asChild>
                    <a href="/status">Status</a>
                  </DropdownMenu.Item>
                  <DropdownMenu.Separator />
                  <DropdownMenu.Item color="red" onSelect={onSignOut}>
                    Sign out
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Root>
            </div>
          </div>
          <Flex align="center" gap="2" className="phone-header-table" style={{ minWidth: 0 }}>
            <span
              className={`phone-dot phone-dot-${live}`}
              role="img"
              aria-label={live === 'live' ? 'Connected' : 'Not connected'}
            />
            <button
              type="button"
              className="phone-title phone-title-btn"
              aria-label={`Switch table, now ${campaign?.name ?? 'your table'}`}
              onClick={() => setScreen('switch')}
            >
              <Text size="4" weight="medium">
                {campaign?.name ?? 'Your table'}
              </Text>
              {elsewhere > 0 && (
                <span
                  className="phone-title-count"
                  role="img"
                  aria-label={`${elsewhere} new on other tables`}
                >
                  {activityText(elsewhere)}
                </span>
              )}
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
          </Flex>
        </header>
        <InstallHint />
        <DecisionBanner />
        <main className="phone-main">
          {screen === 'switch' && (
            <SubScreen title="Tables" onBack={() => setScreen(undefined)}>
              <TableSwitcher
                campaigns={allTables}
                currentId={campaignId}
                onPick={(id) => {
                  setScreen(undefined);
                  if (id === campaignId) return;
                  saveCampaign(id);
                  usePhoneStore.getState().pickCampaign(id);
                }}
              />
            </SubScreen>
          )}
          {screen === 'notifications' && (
            <SubScreen title="Notifications" onBack={() => setScreen(undefined)}>
              <NotificationsScreen />
            </SubScreen>
          )}
          {screen === 'characters' && (
            <SubScreen title="Characters" onBack={() => setScreen(undefined)}>
              <CharactersScreen campaignId={campaignId} />
            </SubScreen>
          )}
          {screen === 'campaign' && (
            <SubScreen title="Campaign" onBack={() => setScreen(undefined)}>
              <CampaignInfoScreen campaignId={campaignId} onLeft={() => setScreen(undefined)} />
            </SubScreen>
          )}
          {screen === 'notes' && isDm && (
            <SubScreen title="Notes" onBack={() => setScreen(undefined)}>
              {ai && (
                <Button size="3" variant="soft" mb="3" onClick={() => setScreen('lore')}>
                  Lore import
                </Button>
              )}
              <GmNotesScreen campaignId={campaignId} />
            </SubScreen>
          )}
          {screen === 'lore' && isDm && (
            <SubScreen
              title="Lore import"
              onBack={() => (reviewing ? setReviewing(false) : setScreen(undefined))}
            >
              <LoreScreen
                campaignId={campaignId}
                reviewing={reviewing}
                onReview={() => setReviewing(true)}
              />
            </SubScreen>
          )}
          {screen === 'welcome' && isDm && (
            <SubScreen title="Welcome" onBack={() => setScreen(undefined)}>
              <WelcomeScreen campaignId={campaignId} />
            </SubScreen>
          )}
          {screen === 'requests' && isDm && (
            <SubScreen title="Invites & Requests" onBack={() => setScreen(undefined)}>
              <InvitesAndRequests campaignId={campaignId} />
            </SubScreen>
          )}
          {!screen && tab === 'chat' && <ChatTab campaignId={campaignId} say={say} />}
          {!screen && tab === 'sessions' && <SessionsTab campaignId={campaignId} />}
          {!screen && tab === 'handouts' && <HandoutsTab campaignId={campaignId} />}
          {!screen && tab === 'inventory' && <InventoryTab campaignId={campaignId} />}
          {!screen && tab === 'history' && <HistoryTab campaignId={campaignId} />}
        </main>
        <nav className="phone-tabs" aria-label="Sections">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`phone-tab ${tab === t.id ? 'phone-tab-on' : ''}`}
              aria-current={tab === t.id ? 'page' : undefined}
              onClick={() => {
                setScreen(undefined);
                usePhoneStore.getState().setTab(t.id as Tab);
              }}
            >
              <span className="phone-tab-icon">
                <Icon name={t.icon} size={20} />
                {t.id === 'inventory' && toConfirm > 0 && (
                  <Badge color="orange" variant="solid" radius="full" className="phone-tab-badge">
                    {toConfirm}
                  </Badge>
                )}
                {t.id === 'history' && unreadSessions > 0 && (
                  <Badge color="violet" variant="solid" radius="full" className="phone-tab-badge">
                    {unreadSessions}
                  </Badge>
                )}
                {t.id === 'handouts' && unreadHandouts > 0 && (
                  <Badge color="violet" variant="solid" radius="full" className="phone-tab-badge">
                    {unreadHandouts}
                  </Badge>
                )}
                {t.id === 'chat' && unread > 0 && (
                  <Badge color="violet" variant="solid" radius="full" className="phone-tab-badge">
                    {unread}
                  </Badge>
                )}
              </span>
              <span className="phone-tab-label">{t.label}</span>
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}

/** A page that replaces the tab content: a Back button and a title over the content. */
function SubScreen({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack: () => void;
  children: ReactNode;
}) {
  return (
    <section className="phone-pad phone-subscreen" aria-label={title}>
      <Flex align="center" gap="2" mb="3">
        <BackButton onClick={onBack} />
        <Heading size="5" as="h2">
          {title}
        </Heading>
      </Flex>
      {children}
    </section>
  );
}

/** The Home-page look around the screens that come before the tabs: the shared header on the page background. */
function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="phone-page">
      <div className="phone-top">
        <SiteHeader current="chat" />
      </div>
      <div className="phone-page-body">{children}</div>
    </div>
  );
}
