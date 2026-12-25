import type { JobQueue, RecordsStore, PortraitStore } from '@vtt-chat-app/ai';
import { ALL_FEATURES } from '@vtt-chat-app/shared';
import express, { type Express } from 'express';

import { AccountService } from './auth/accountService.js';
import { SignupService } from './auth/signupService.js';
import { DeviceFlow } from './auth/deviceFlow.js';
import { CampaignService } from './campaigns/campaignService.js';
import { JoinRequestService } from './campaigns/joinRequests.js';
import { joinRequestRoutes } from './http/joinRequestRoutes.js';
import { DEFAULT_TRUST_PROXY, type BackendConfig } from './config.js';
import { signupRoutes } from './http/signupRoutes.js';
import { helpFiles } from './http/helpRoutes.js';
import { inviteRoutes, webNotFound, webPages } from './http/joinRoutes.js';
import type { User, WhisperCard } from '../types/index.js';
import type { DdbSyncService } from './ddb/ddbSyncService.js';
import { avatarRoutes } from './http/avatarRoutes.js';
import { OidcClient } from './auth/oidc.js';
import { oidcRoutes } from './http/oidcRoutes.js';
import { ddbRoutes } from './http/ddbRoutes.js';
import { statusApi, statusPage } from './http/statusRoutes.js';
import type { StatusService } from './status/statusService.js';
import { authRoutes } from './http/authRoutes.js';
import { campaignRoutes } from './http/campaignRoutes.js';
import { NoMailTransport, type MagicLinkSender } from './http/delivery.js';
import { errorHandler, requireAuth } from './http/middleware.js';
import { RateLimiter } from './http/rateLimit.js';
import { loreRoutes } from './http/loreRoutes.js';
import { LoreReview } from './lore/loreReview.js';
import { LoreService } from './lore/loreService.js';
import type { LoreStore } from './lore/loreStore.js';
import { gmNotesRoutes } from './http/gmNotesRoutes.js';
import { handoutRoutes } from './http/handoutRoutes.js';
import { welcomeRoutes } from './http/welcomeRoutes.js';
import { lootRoutes } from './http/lootRoutes.js';
import type { UsageCounter } from './usage/usageCounter.js';
import { usageMiddleware } from './usage/usageMiddleware.js';
import { notificationRoutes, sessionRoutes } from './http/scheduleRoutes.js';
import { soundLibraryRoutes, soundPlaybackRoutes } from './http/soundRoutes.js';
import { portraitListRoutes, portraitRoutes } from './http/portraitRoutes.js';
import { recordsRoutes } from './http/recordsRoutes.js';
import type { MediaStorage } from './media/mediaStorage.js';
import { ScheduleService } from './schedule/scheduleService.js';
import type { ScheduleStore } from './schedule/scheduleStore.js';
import { SoundLibraryService } from './soundboard/soundLibraryService.js';
import type { SoundStore } from './soundboard/soundStore.js';
import { GmNotesService } from './table/gmNotesService.js';
import { HandoutService } from './table/handoutService.js';
import { WelcomeService } from './table/welcomeService.js';
import { countUnreadHandouts } from './table/handoutUnread.js';
import type { RecallLive } from './recall/liveIndex.js';
import type { RecallService } from './recall/recallService.js';
import type { CampaignSearch } from './search/campaignSearch.js';
import { recallRoutes } from './http/recallRoutes.js';
import { LootService } from './table/lootService.js';
import type { TableStore } from './table/tableStore.js';
import { RecordingState } from './recording/recordingState.js';
import type { RecordingChange } from './recording/recordingState.js';
import type { Store } from './store/store.js';
import { protocolGate, serverVersion, versionRoutes } from './version.js';
import { resolveDownloads } from './updates/downloads.js';

/** What the realtime layer is told about a loot item. */
export type LootAnnouncement = {
  id: string;
  campaignId: string;
  name: string;
  description?: string;
  quantity: number;
  claimedBy: string | null;
  kind: 'item' | 'coin';
  itemType: string;
  rarity: string | null;
  claimedFor: 'self' | 'party' | 'split' | 'assigned' | null;
  split: { shares: { userId: string; amount: number }[]; remainder: number } | null;
};

export interface AppDeps {
  config: BackendConfig;
  /** The DM's app reports a character-voice change; audio capture notes it in the recording's timeline. */
  onVoiceEffect?: (campaignId: string, accountId: string, voice: string) => void;
  /** Server dev mode: a DM may delete a session of any length (with the app's dev builds on too). */
  devMode?: boolean;
  store: Store;
  /** Character portraits (needs a database outside tests). */
  portraits?: PortraitStore;
  /** Lore Import's tables. The routes are mounted only with this and `features.ai`. */
  lore?: LoreStore;
  /** Queues Lore Import's work for the worker: a build, or reading uploaded files. */
  loreEnqueue?: (campaignId: string, job: 'build' | 'read' | 'links') => Promise<void>;
  /** Whether a campaign's link job is still waiting or running. */
  loreLinksPending?: (campaignId: string) => Promise<boolean>;
  /** Hands the Lore Import service to whoever runs its daily sweep (index.ts). */
  onLoreService?: (service: LoreService) => void;
  /** D&D Beyond character sync (link, sync now, unlink). Routes answer 'disabled' without it. */
  ddb?: DdbSyncService;
  /** The public status data at `/api/status`. */
  status?: StatusService;
  /** Delivers magic-link tokens. Defaults to "not configured". */
  sender?: MagicLinkSender;
  /** Realtime hooks, so REST changes reach live sockets. Optional: REST works without a hub. */
  realtime?: {
    revokeSession(sessionId: string): void;
    /** Something was queued for Lore Import: watch it for the DM. */
    watchLore?(campaignId: string): void;
    announceRosterChanged(campaignId: string): void | Promise<void>;
    /** A campaign's name, description or Public/Private setting changed. */
    announceCampaignUpdated?(campaignId: string): void;
    /** Sends a frame to every live socket of a person. */
    sendToUser?(userId: string, type: string, data: unknown): void;
    announceRecording(change: RecordingChange): void;
    /** Re-reads where processing happens, so the notice sent with the next recording change is current. */
    refreshProcessing?(): Promise<void>;
    /** How long the campaign's DM has had no connection (0 while connected). */
    dmAwayMs?(campaignId: string): Promise<number>;
    announceHandoutShown?(
      campaignId: string,
      handout: {
        id: string;
        title: string;
        kind: string;
        body?: string | null;
        mediaIds?: string[];
      },
      audience: { everyone: boolean; userIds: string[] },
      dmIds: string[],
    ): void;
    announceHandoutRemoved?(campaignId: string, handoutId: string): void;
    /** The welcome whisper (protocol 7): one persisted whisper to each recipient, from the DM. */
    announceWelcome?(
      campaignId: string,
      recipientIds: string[],
      line: { senderId: string; text: string; card?: WhisperCard },
    ): Promise<void>;
    announceHandoutChanged?(
      campaignId: string,
      handout: { id: string; visibility: string; recipients: string[] },
      dmIds: string[],
    ): void;
    announceLootRedropped?(item: LootAnnouncement): void;
    announceLootConfirmed?(
      campaignId: string,
      itemId: string,
      confirmed: boolean,
      userIds: readonly string[],
    ): void;
    announceLoot?(event: 'dropped' | 'claimed' | 'removed', item: LootAnnouncement): void;
  };
  /** Shared with the realtime hub so REST changes and snapshots agree. Defaults to a fresh one. */
  recording?: RecordingState;
  /** Saves each recording change before it is announced (audio capture's `persist`). */
  persistRecording?: (change: RecordingChange) => Promise<void>;
  /** A campaign's recorded history (transcripts, summaries, search). Omit to leave those routes off. */
  records?: RecordsStore;
  /** The worker's job queue, so the DM can have a recording's raw audio deleted. */
  jobs?: JobQueue;
  /** Handouts, maps, images and snippets. Omit to leave those routes off. */
  table?: TableStore;
  /** Recall's live writes (0.8.0); needs Postgres. */
  liveIndex?: RecallLive;
  /** Recall's search (0.8.0, rows 1–2); needs Postgres. */
  recall?: RecallService;
  /** The shared search behind Recall and History search (0.8.2); needs Postgres. */
  search?: CampaignSearch;
  /** Usage counters (0.8.2, phase 2): counts uses of listed features when the operator turned them on. */
  usage?: UsageCounter;
  /** Where uploaded file bytes live. Without it only text snippets work. */
  media?: MediaStorage;
  /** The DM's sound library. Needs `table` and (for clips) `media`. */
  sounds?: SoundStore;
  /** Session schedule, RSVPs and stored notifications. */
  schedule?: ScheduleStore;
  /** Called after notifications are stored, so live sockets can be told straight away. */
  onNotified?: () => void;
}

const MINUTE = 60_000;

/**
 * The REST surface — the rare, heavy actions (sign-up, sign-in, password/profile changes, creating
 * campaigns, invites, voice tokens). Everything live and frequent goes over the WebSocket layer
 * instead (`realtime/`, docs/architecture/SYNC-PROTOCOL.md); the `realtime` hooks below connect the two.
 */
export function createApp({
  config,
  store,
  ddb,
  status,
  sender,
  realtime,
  recording,
  persistRecording,
  records,
  jobs,
  table,
  liveIndex,
  recall,
  search,
  usage,
  media,
  lore,
  loreEnqueue,
  loreLinksPending,
  onLoreService,
  sounds,
  schedule,
  onNotified,
  onVoiceEffect,
  devMode,
  portraits,
}: AppDeps): Express {
  const accounts = new AccountService({ store });
  const devices = new DeviceFlow({ store, accounts });
  const signups = new SignupService({ store, accounts });
  const campaigns = new CampaignService({ store });
  const scheduleService = schedule
    ? new ScheduleService({ store, schedule, ...(onNotified ? { onNotified } : {}) })
    : undefined;
  const joins = new JoinRequestService({
    store,
    hooks: {
      ...(scheduleService ? { notify: (ids, n) => scheduleService.notify(ids, n) } : {}),
      ...(realtime?.sendToUser
        ? { sendToUser: (id, type, data) => realtime.sendToUser?.(id, type, data) }
        : {}),
      ...(realtime ? { rosterChanged: (id) => realtime.announceRosterChanged(id) } : {}),
    },
  });

  const app = express();
  // Trust Caddy (by default on the same host) for the real client address, used by the per-IP rate
  // limits and shown when approving a device. Compose needs `TRUST_PROXY=loopback, uniquelocal`.
  app.set('trust proxy', config.trustProxy ?? DEFAULT_TRUST_PROXY);
  app.disable('x-powered-by');
  if (usage) app.use(usageMiddleware(usage));
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  // The DM's notes page reads its own, larger JSON body (gmNotesRoutes.ts); everything else stays small.
  const smallJson = express.json({ limit: '100kb' });
  // So does Lore Import: a paste is large, and nobody but the DM gets a body read at all (loreRoutes.ts).
  app.use((req, res, next) =>
    /^\/api\/campaigns\/[^/]+\/(gm\/notes$|lore(\/|$))/i.test(req.path)
      ? next()
      : smallJson(req, res, next),
  );

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  // What this server is, readable by any client (even one the gate below refuses), then the gate itself:
  // the desktop app sends its protocol version on every request and is told to update if it differs.
  const version = serverVersion();
  app.use('/api/version', versionRoutes(version, config.features ?? ALL_FEATURES));
  app.use('/api', protocolGate(version));

  const downloads = (dev: boolean) =>
    resolveDownloads(config.clientDownloads, config.updatesDir, { dev });
  const inviteLimiter = new RateLimiter(20, 15 * MINUTE);
  app.use('/api/invites', inviteRoutes({ campaigns, inviteLimiter }));
  app.use(
    '/api/signup-requests',
    signupRoutes({ signups, signupLimiter: new RateLimiter(5, 60 * MINUTE) }),
  );
  // Where to get the app. Signed-in accounts only: the links are not on the public status page or the invite preview.
  app.get('/api/downloads', requireAuth(accounts), async (req, res) => {
    res.json(await downloads(req.query.dev === '1'));
  });
  if (status) app.use('/api/status', statusApi(status));
  if (config.statusDir) {
    const page = statusPage(config.statusDir);
    if (page) app.use(page);
  }
  if (config.helpDir) app.use(helpFiles(config.helpDir));
  if (config.webDir) {
    const pages = webPages(config.webDir, {
      campaigns,
      publicUrl: config.publicUrl,
      ogLimiter: new RateLimiter(60, MINUTE),
    });
    if (pages) app.use(pages);
  }

  if (config.updatesDir) {
    // Signed installers and `latest.json`, produced by the release script. The tray app checks
    // `<server>/updates/latest.json`; the signature, not this endpoint, is what makes an update
    // trustworthy, so this is plain static serving — but never cached, or a new release is invisible.
    app.use(
      '/updates',
      express.static(config.updatesDir, {
        index: false,
        dotfiles: 'ignore',
        setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache'),
      }),
    );
    // A channel with nothing to offer (a new MAJOR.MINOR before its first release) has no manifest. The updater
    // reads 204 as "up to date"; a 404 would be a failed check.
    app.get(['/updates/latest.json', '/updates/dev/latest.json'], (_req, res) => {
      res.set('Cache-Control', 'no-cache').status(204).end();
    });
  }

  // Which optional sign-in methods exist, so the app only offers what works.
  // It also names the current recording-notice version, so a sign-in screen can ask a returning player to
  // accept a changed notice. Public and harmless: the wording is in the apps, the version is just a label.
  app.get('/api/auth/providers', async (_req, res, next) => {
    try {
      const { consentVersion, signupRequests } = await store.getSettings();
      res.json({
        oidc: config.oidc !== undefined,
        mail: config.smtp !== undefined,
        consentVersion,
        signupRequests: signupRequests === 'on',
      });
    } catch (error) {
      next(error);
    }
  });
  if (config.oidc) app.use('/api/auth/oidc', oidcRoutes(new OidcClient(config.oidc), accounts));
  app.use(
    '/api/auth',
    authRoutes({
      accounts,
      devices,
      sender: sender ?? new NoMailTransport(),
      loginLimiter: new RateLimiter(10, 15 * MINUTE),
      // Generous for a table signing in behind one home router; stops one address grinding through emails.
      addressLimiter: new RateLimiter(60, 15 * MINUTE),
      linkLimiter: new RateLimiter(10, 15 * MINUTE),
      // Keyed by address only (a caller-chosen request id would let the key space grow without bound):
      // about ten apps polling every 2 s behind one NAT for the full 5 minutes.
      pollLimiter: new RateLimiter(1500, 5 * MINUTE),
      ...(realtime ? { onSessionRevoked: (id: string) => realtime.revokeSession(id) } : {}),
      ...(realtime
        ? {
            onProfileChanged: (userId: string) => {
              void store
                .listMembershipsForUser(userId)
                .then((list) =>
                  Promise.all(list.map((m) => realtime.announceRosterChanged(m.campaignId))),
                )
                .catch((error: unknown) =>
                  console.error('[backend] could not announce the new name', error),
                );
            },
          }
        : {}),
    }),
  );
  // Handouts and the welcome whisper: built here because the two join routes below welcome a new player.
  const handouts = table
    ? new HandoutService({ store, table, media, ...(liveIndex ? { liveIndex } : {}) })
    : undefined;
  const welcome =
    table && handouts
      ? new WelcomeService({
          store,
          table,
          handouts,
          send: async (campaignId, to, line) => {
            await realtime?.announceWelcome?.(campaignId, to, line);
          },
        })
      : undefined;
  const welcomeOnJoin = welcome
    ? (campaignId: string, userId: string) =>
        welcome
          .onJoin(campaignId, userId)
          .catch((error: unknown) => console.error('[backend] could not welcome a player', error))
    : undefined;
  app.use(
    '/api/campaigns',
    joinRequestRoutes({
      accounts,
      joins,
      campaigns,
      ...(welcomeOnJoin ? { onJoined: welcomeOnJoin } : {}),
      requestLimiter: new RateLimiter(10, 60 * MINUTE),
      ...(realtime?.announceCampaignUpdated
        ? { onCampaignChanged: (id: string) => realtime.announceCampaignUpdated!(id) }
        : {}),
    }),
  );
  app.use(
    '/api/campaigns',
    campaignRoutes({
      accounts,
      campaigns,
      store,
      ...(welcomeOnJoin ? { onJoined: welcomeOnJoin } : {}),
      ...(table
        ? {
            unreadHandouts: (campaignId: string, userId: string) =>
              countUnreadHandouts(table, campaignId, userId),
          }
        : {}),
      ...(ddb?.enabled
        ? {
            createLinkedCharacter: (user: User, campaignId: string, url: string) =>
              ddb.createLinked(user, campaignId, url),
          }
        : {}),
      liveKit: {
        url: config.liveKitUrl,
        apiKey: config.liveKitApiKey,
        apiSecret: config.liveKitApiSecret,
      },
      inviteLimiter,
      recording: recording ?? new RecordingState(),
      ...(persistRecording ? { persistRecording } : {}),
      recordingGraceMs: (config.recordingGraceSeconds ?? 30) * 1000,
      ...(realtime?.dmAwayMs ? { dmAwayMs: (id: string) => realtime.dmAwayMs!(id) } : {}),
      ...(realtime
        ? {
            onRosterChanged: (id: string) => {
              void Promise.resolve(realtime.announceRosterChanged(id)).catch((error: unknown) =>
                console.error('[backend] could not announce the roster', error),
              );
            },
          }
        : {}),
      ...(realtime
        ? { onRecordingChanged: (change: RecordingChange) => realtime.announceRecording(change) }
        : {}),
      ...(realtime?.refreshProcessing
        ? { beforeRecordingChange: () => realtime.refreshProcessing!() }
        : {}),
    }),
  );

  if (records) {
    app.use(
      '/api/campaigns/:campaignId/recordings',
      recordsRoutes({
        accounts,
        store,
        records,
        ...(search ? { search } : {}),
        ...(jobs ? { jobs } : {}),
        ...(onVoiceEffect ? { onVoiceEffect } : {}),
        ...(devMode ? { devMode } : {}),
        ...(portraits ? { portraits } : {}),
      }),
    );
  }

  if (portraits) {
    app.use(
      '/api/campaigns/:campaignId/characters/:characterId/portrait',
      portraitRoutes({ accounts, store, portraits }),
    );
    app.use(
      '/api/campaigns/:campaignId/portraits',
      portraitListRoutes({ accounts, store, portraits }),
    );
  }

  if (recall) app.use('/api/campaigns/:campaignId/recall', recallRoutes({ accounts, recall }));
  if (media) app.use('/api/avatars', avatarRoutes({ accounts, media, store }));
  app.use('/api/ddb', ddbRoutes({ accounts, ...(ddb ? { ddb } : {}) }));

  if (table && handouts && welcome) {
    const maxFileBytes = config.gmNotesMaxBytes ?? 100 * 1024 * 1024;
    const gm = new GmNotesService({
      store,
      table,
      media,
      maxFileBytes,
      ...(liveIndex ? { liveIndex } : {}),
      ...(records
        ? {
            recordingNumbers: async (campaignId: string) =>
              new Map(
                (await records.listRecordingsForCampaign(campaignId))
                  .sort((a, b) => a.startedAt - b.startedAt)
                  .map((r, i) => [r.id, i + 1]),
              ),
          }
        : {}),
    });
    app.use('/api/campaigns/:campaignId/gm', gmNotesRoutes({ accounts, gm, maxFileBytes }));
    if (lore && (config.features ?? ALL_FEATURES).ai) {
      const loreService = new LoreService({
        store,
        table,
        lore,
        media,
        maxFileBytes,
        notes: gm,
        ...(config.loreArchiveDays === undefined ? {} : { archiveDays: config.loreArchiveDays }),
        ...(liveIndex ? { recall: liveIndex } : {}),
        ...(loreLinksPending ? { linkJobPending: loreLinksPending } : {}),
        ...(loreEnqueue
          ? {
              enqueue: async (id: string, job: 'build' | 'read' | 'links') => {
                await loreEnqueue(id, job);
                realtime?.watchLore?.(id);
              },
            }
          : {}),
      });
      onLoreService?.(loreService);
      app.use(
        '/api/campaigns/:campaignId/lore',
        loreRoutes({
          accounts,
          lore: loreService,
          review: new LoreReview({
            lore,
            gm,
            handouts,
            media,
            loot: new LootService({ store, table }),
          }),
          maxFileBytes,
        }),
      );
    }
    app.use(
      '/api/campaigns/:campaignId/handouts',
      handoutRoutes({
        accounts,
        handouts,
        ...(realtime?.announceHandoutShown
          ? {
              onShown: (campaignId, handout, audience) => {
                void store
                  .listMemberships(campaignId)
                  .then((ms) =>
                    realtime.announceHandoutShown?.(
                      campaignId,
                      handout,
                      audience,
                      ms.filter((m) => m.role === 'dm').map((m) => m.userId),
                    ),
                  )
                  .catch((error: unknown) =>
                    console.error('[backend] could not announce the handout', error),
                  );
              },
            }
          : {}),
        ...(realtime?.announceHandoutChanged
          ? {
              onChanged: (campaignId, handout) => {
                void store
                  .listMemberships(campaignId)
                  .then((ms) =>
                    realtime.announceHandoutChanged?.(
                      campaignId,
                      handout,
                      ms.filter((m) => m.role === 'dm').map((m) => m.userId),
                    ),
                  )
                  .catch((error: unknown) =>
                    console.error('[backend] could not announce the handout change', error),
                  );
              },
            }
          : {}),
        ...(realtime?.announceHandoutRemoved
          ? {
              onRemoved: (campaignId, handoutId) =>
                realtime.announceHandoutRemoved?.(campaignId, handoutId),
            }
          : {}),
      }),
    );
  }

  if (welcome) {
    const announceShown = realtime?.announceHandoutShown;
    app.use(
      '/api/campaigns/:campaignId/welcome',
      welcomeRoutes({
        accounts,
        welcome,
        ...(announceShown
          ? {
              onShown: (campaignId, handout, audience) => {
                void store
                  .listMemberships(campaignId)
                  .then((ms) =>
                    announceShown(
                      campaignId,
                      handout,
                      audience,
                      ms.filter((m) => m.role === 'dm').map((m) => m.userId),
                    ),
                  )
                  .catch((error: unknown) =>
                    console.error('[backend] could not announce the welcome handout', error),
                  );
              },
            }
          : {}),
        ...(realtime?.announceHandoutRemoved
          ? {
              onRemoved: (campaignId, handoutId) =>
                realtime.announceHandoutRemoved?.(campaignId, handoutId),
            }
          : {}),
      }),
    );
  }

  if (table) {
    app.use(
      '/api/campaigns/:campaignId/loot',
      lootRoutes({
        accounts,
        loot: new LootService({
          store,
          table,
          ...(scheduleService ? { notify: (ids, n) => scheduleService.notify(ids, n) } : {}),
        }),
        ...(realtime?.announceLoot
          ? { onChange: (event, item) => realtime.announceLoot?.(event, item) }
          : {}),
        ...(realtime?.announceLootRedropped
          ? { onRedrop: (item) => realtime.announceLootRedropped?.(item) }
          : {}),
        ...(realtime?.announceLootConfirmed
          ? {
              onConfirmed: (campaignId, itemId, confirmed, userIds) =>
                realtime.announceLootConfirmed?.(campaignId, itemId, confirmed, userIds),
            }
          : {}),
      }),
    );
  }

  if (table && sounds) {
    const library = new SoundLibraryService({ store, sounds, table, media });
    app.use(
      '/api/soundboard',
      soundLibraryRoutes({
        accounts,
        library,
        ...(realtime?.sendToUser
          ? {
              onPrefsChanged: (userId: string, prefs: unknown) =>
                realtime.sendToUser?.(userId, 'sound.prefs', prefs),
            }
          : {}),
      }),
    );
    app.use('/api/campaigns/:campaignId/sounds', soundPlaybackRoutes({ accounts, library }));
  }

  if (scheduleService) {
    const service = scheduleService;
    app.use('/api/campaigns/:campaignId/sessions', sessionRoutes({ accounts, schedule: service }));
    app.use('/api/notifications', notificationRoutes({ accounts, schedule: service }));
  }

  if (config.webDir) {
    const notFound = webNotFound(config.webDir, config.publicUrl);
    if (notFound) app.use(notFound);
  }
  app.use(errorHandler);
  return app;
}
