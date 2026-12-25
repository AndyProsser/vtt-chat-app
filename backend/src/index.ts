export * from './types/index.js';
export * from './consts/index.js';
export * from './lib/index.js';

import { createAiStatus } from './lib/status/aiStatus.js';
import { measureLoad } from './lib/status/load.js';
import { processingLocation } from '@vtt-chat-app/shared';
import { LoreReadyMailer } from './lib/lore/loreMailer.js';
import { MemoryLoreStore, PostgresLoreStore } from './lib/lore/loreStore.js';
import { ConnectionLog } from './lib/realtime/connectionLog.js';
import {
  MemoryConnectionLogStore,
  PostgresConnectionLogStore,
} from './lib/realtime/connectionLogStore.js';
import { UsageCounter } from './lib/usage/usageCounter.js';
import { PostgresUsageStore } from './lib/usage/usageStore.js';
import { PostgresConsentStore } from './lib/recording/consentStore.js';
import { createServer } from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { Valkey } from 'iovalkey';

import type { RecordingChange } from './lib/recording/recordingState.js';
import {
  AccountService,
  attachWebSocketServer,
  createApp,
  Hub,
  loadConfig,
  MemoryReplayBuffer,
  MemoryStore,
  migrate,
  PostgresStore,
  createPool,
  failureLog,
  SERVER_POOL,
  keyValueFromRedisClient,
  ValkeyReplayBuffer,
  type RedisClientLike,
  type ReplayBuffer,
  type Store,
  MemoryAckStore,
  RecordingCapture,
  createLiveKitRecorder,
  DiskMediaStorage,
  MemoryScheduleStore,
  PartyService,
  createLiveKitAudioRouter,
  MemorySoundStore,
  seedCatalogue,
  DEFAULT_CATALOGUE_DIR,
  NotificationRelay,
  PostgresScheduleStore,
  ScheduleService,
  StatusService,
  measureFirstDisk,
  AvatarSweeper,
  HandoutMediaSweeper,
  createSmtpMailTransport,
  type StatusProbe,
  CampaignService,
  DdbSyncService,
  startSheetReadings,
  MemoryTableStore,
  PostgresSoundStore,
  PostgresTableStore,
  RowPruner,
} from './lib/index.js';
import { countUnreadHandouts } from './lib/table/handoutUnread.js';
import { logValkeyOutages } from './lib/valkeyLog.js';
import {
  MemoryRecordsStore,
  PORTRAIT_READ_JOB,
  PostgresJobQueue,
  PostgresPortraitStore,
  PostgresRecordsStore,
  readLocalAiStatus,
  type RecordsStore,
} from '@vtt-chat-app/ai';
import type pg from 'pg';
import { INDEX_FILES_JOB, PostgresPassageStore, PostgresRecallSources } from '@vtt-chat-app/ai';
import { LiveIndex } from './lib/recall/liveIndex.js';
import { RecallService } from './lib/recall/recallService.js';
import { CampaignSearch } from './lib/search/campaignSearch.js';
import { PostgresRecallStore } from './lib/recall/recallStore.js';
import { createSettingsEmbedder } from './lib/recall/settingsEmbedder.js';
import { syncFromConfig } from './lib/updates/runSync.js';
import { DigestService } from './lib/digest/digestService.js';

const isEntryPoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntryPoint) {
  // A promise somebody forgot to catch must not take the server down: Node's default for an unhandled rejection is to
  // exit, which ends every live voice connection and any open recording. Log it loudly instead and keep serving; the
  // stack names the place to fix. (A thrown, uncaught exception still exits: the process state is then unknown.)
  process.on('unhandledRejection', (reason) => {
    console.error('[backend] BUG: a promise failed and nothing caught it; still running', reason);
  });
  const config = loadConfig();
  let store: Store;
  let pool: pg.Pool | undefined;
  if (config.databaseUrl !== undefined) {
    pool = createPool(config.databaseUrl, SERVER_POOL);
    const applied = await migrate(pool);
    if (applied.length > 0) console.log(`[backend] applied migrations: ${applied.join(', ')}`);
    store = new PostgresStore(pool);
  } else {
    // Valkey-backed replay isn't wired in yet either; both are lost on restart.
    console.warn(
      '[backend] DATABASE_URL not set: using in-memory stores, accounts and campaigns are lost on restart',
    );
    store = new MemoryStore();
  }
  let replay: ReplayBuffer;
  let valkey: Valkey | undefined;
  if (config.valkeyUrl !== undefined) {
    valkey = new Valkey(config.valkeyUrl);
    // It reconnects by itself; without a listener every retry prints an "Unhandled error event" (valkeyLog.ts).
    logValkeyOutages(valkey);
    replay = new ValkeyReplayBuffer(keyValueFromRedisClient(valkey as unknown as RedisClientLike));
  } else {
    console.warn('[backend] VALKEY_URL not set: replay buffer is in-memory, lost on restart');
    replay = new MemoryReplayBuffer();
  }
  const records: RecordsStore = pool ? new PostgresRecordsStore(pool) : new MemoryRecordsStore();
  const table = pool ? new PostgresTableStore(pool) : new MemoryTableStore();
  const lore = pool ? new PostgresLoreStore(pool) : new MemoryLoreStore();
  // Usage counters (0.8.2): kept for the operator, who switches them on (`usage.counters`); needs the database.
  const usage = pool
    ? new UsageCounter({
        store: new PostgresUsageStore(pool),
        enabled: async () => (await store.getSettings()).usageCounters === 'on',
        log: (line) => console.warn(`[usage] ${line}`),
      })
    : undefined;
  usage?.start();
  // Recall (0.8.0): search and live writes need Postgres (pgvector). Without a database there is no Recall at all.
  const recallParts = pool
    ? (() => {
        const aiSettings = async () => (await store.getSettings()).ai;
        const jobs = new PostgresJobQueue(pool);
        const passages = new PostgresPassageStore(pool);
        const embedder = createSettingsEmbedder(config.ollamaUrl, aiSettings);
        const log = (line: string) => console.warn(`[recall] ${line}`);
        const recallStore = new PostgresRecallStore(pool);
        const search = new CampaignSearch({
          passages,
          recall: recallStore,
          embedder,
          settings: aiSettings,
          log,
        });
        return {
          liveIndex: new LiveIndex({
            passages,
            terms: new PostgresRecallSources(pool),
            embedder,
            settings: aiSettings,
            recordingAt: (campaignId, at) =>
              new PostgresRecallSources(pool).recordingAt(campaignId, at),
            enqueueCampaign: async (campaignId) =>
              // Notes or a handout changed: redo those (with their PDFs), not the whole campaign (final review).
              void (await jobs.enqueue(
                { kind: INDEX_FILES_JOB, campaignId, dedupeQueuedOnly: true },
                Date.now(),
              )),
            log,
          }),
          search,
          recall: new RecallService({
            store,
            passages,
            recall: recallStore,
            embedder,
            settings: aiSettings,
            finder: search,
            log,
          }),
        };
      })()
    : undefined;
  const liveIndex = recallParts?.liveIndex;
  const recall = recallParts?.recall;
  const search = recallParts?.search;
  const sounds = pool ? new PostgresSoundStore(pool) : new MemorySoundStore();
  const schedule = pool ? new PostgresScheduleStore(pool) : new MemoryScheduleStore();
  const media = config.mediaDir ? new DiskMediaStorage(config.mediaDir) : undefined;
  if (config.starterSounds && media) {
    // The shared starter catalogue (backend/assets/sounds). A bad pack is logged, never fatal.
    try {
      const seeded = await seedCatalogue({
        dir: fileURLToPath(DEFAULT_CATALOGUE_DIR),
        sounds,
        table,
        media,
      });
      if (seeded.sounds > 0)
        console.log(
          `[backend] starter sounds: ${seeded.sounds} sounds, ${seeded.boards} boards, ${seeded.scenes} scenes`,
        );
    } catch (error) {
      console.error('[backend] starter sounds not loaded:', error);
    }
  }
  // The acknowledgement store is shared: the hub records who heard the cue, and audio capture only
  // starts a player's track once they have.
  // Who heard each recording's start cue is also saved (with the database), so a restart does not forget it.
  const acks = new MemoryAckStore({
    ...(pool ? { consents: new PostgresConsentStore(pool) } : {}),
    log: (line) => console.warn(`[recording] ${line}`),
  });
  let capture: RecordingCapture | undefined;
  /** Set below once D&D Beyond sync exists: it reads the party's sheets as a recording starts and stops
   * (and, on a timer of its own, while it runs). */
  let snapshotParty: ((change: RecordingChange) => void) | undefined;
  // Voice groups: enforced through LiveKit when it is reachable (the same server the recorder uses).
  const hubRef: { current?: Hub } = {};
  const audioRouter = createLiveKitAudioRouter({
    apiUrl: config.liveKitApiUrl,
    apiKey: config.liveKitApiKey,
    apiSecret: config.liveKitApiSecret,
  });
  const parties = new PartyService({
    store,
    router: audioRouter,
    emit: (campaignId, type, data) => {
      hubRef.current?.broadcastToCampaign(campaignId, type, data);
      // A split or merge is a story moment: the recording's timeline notes it (who went where, by name).
      if (type === 'party.state')
        capture?.onPartyState(campaignId, data as Parameters<RecordingCapture['onPartyState']>[1]);
    },
    notice: (campaignId, text) => hubRef.current?.postNotice(campaignId, text) ?? Promise.resolve(),
    log: (line) => console.warn(`[parties] ${line}`),
  });
  parties.startTicking();
  // Connection diagnostics (0.9.x): 7 days of link samples and drops, read with `vtt-admin connections`.
  const connections = new ConnectionLog({
    store: pool ? new PostgresConnectionLogStore(pool) : new MemoryConnectionLogStore(),
    log: (line) => console.warn(`[connections] ${line}`),
  });
  const hub = new Hub({
    connections,
    store,
    lore: {
      state: async (campaignId) => {
        const [build, sources, waiting] = await Promise.all([
          lore.latestBuild(campaignId),
          lore.listSources(campaignId),
          lore.listItems(campaignId, 'waiting'),
        ]);
        return {
          build: build ?? null,
          reading: sources.some((s) => s.status === 'reading'),
          waiting: waiting.length,
        };
      },
    },
    ...(usage ? { usage } : {}),
    ...(liveIndex ? { liveIndex } : {}),
    ...(recall
      ? {
          recall: {
            state: (id: string) => recall.state(id),
            warmUp: (id: string) => recall.warmUp(id),
          },
        }
      : {}),
    accounts: new AccountService({ store }),
    replay,
    acks,
    sounds,
    schedule,
    parties,
    onMemberRemoved: (campaignId, userId) => void audioRouter.remove?.(campaignId, userId),
    onRecordingChange: (change) => {
      capture?.onRecordingChange(change);
      snapshotParty?.(change);
    },
    persistRecording: async (change) => capture?.persist(change),
    onRecordingAck: (campaignId) => capture?.onAck(campaignId),
    onTableEvent: (campaignId, type, data, only) =>
      capture?.onTableEvent(campaignId, type, data, only),
    onPublicChat: (campaignId, line) => capture?.onChat(campaignId, line),
    onLoot: (campaignId, event, item) => capture?.onLoot(campaignId, event, item),
    // A session counts once its tale exists (processed), and until this person marks it read.
    unreadSessions: async (campaignId, userId) => {
      const done = (await records.listRecordingsForCampaign(campaignId)).filter(
        (r) => r.status === 'processed',
      );
      const read = await store.listSessionReads(
        userId,
        done.map((r) => r.id),
      );
      return done.filter((r) => !read.has(r.id)).length;
    },
    unreadHandouts: (campaignId, userId) => countUnreadHandouts(table, campaignId, userId),
    recordingGraceMs: config.recordingGraceSeconds * 1000,
  });
  hubRef.current = hub;
  if (config.recordingsDir !== undefined && pool !== undefined) {
    capture = new RecordingCapture({
      recorder: createLiveKitRecorder({
        apiUrl: config.liveKitApiUrl,
        apiKey: config.liveKitApiKey,
        apiSecret: config.liveKitApiSecret,
        includeEffects: config.recordSoundboard,
      }),
      records,
      jobs: new PostgresJobQueue(pool),
      acks,
      purgeOnNextSession: async () => (await store.getSettings()).audioPurgeOnNextSession === 'on',
      dir: config.recordingsDir,
      cues: config.recordCues,
      describeSound: async (soundId) => {
        const sound = await sounds.getSound(soundId);
        return sound ? { name: sound.name, category: sound.category } : undefined;
      },
      describeScene: async (sceneId) => {
        const scene = await sounds.getScene(sceneId);
        const names: string[] = [];
        for (const layer of scene?.layers ?? []) {
          const sound = await sounds.getSound(layer.soundId);
          if (sound) names.push(sound.name);
        }
        return names;
      },
      speakerName: async (campaignId, accountId) => {
        const membership = await store.getMembership(campaignId, accountId);
        const character = membership?.activeCharacterId
          ? await store.getCharacter(membership.activeCharacterId)
          : undefined;
        return character?.name ?? (await store.getUser(accountId))?.displayName ?? accountId;
      },
      log: (line) => console.log(`[recording] ${line}`),
      // Someone who heard the start cue has not been captured for a minute (Egress busy or failing): the table is told,
      // so nobody believes a voice is in the record when it is not (second review, 2026-12-12). The server keeps trying.
      onNotCaptured: (campaignId, _recordingId, accountId) =>
        void (async () => {
          const membership = await store.getMembership(campaignId, accountId);
          const character = membership?.activeCharacterId
            ? await store.getCharacter(membership.activeCharacterId)
            : undefined;
          const name =
            character?.name ?? (await store.getUser(accountId))?.displayName ?? 'Someone';
          await hub.postNotice(
            campaignId,
            `${name}'s voice is not being recorded yet: the server is still trying.`,
          );
        })().catch(() => undefined),
      // The saved recording state is the truth after a restart (2026-12-12): the flag comes back from it, carrying on
      // only if audio capture never stopped, otherwise paused for the DM to resume. The table is told in its chat.
      onRestored: (r) => {
        hub.recording.restore(r.campaignId, r);
        if (r.why === 'paused-by-restart')
          void hub
            .postNotice(
              r.campaignId,
              'The server restarted and the recording is paused: what was said before is kept. The DM can resume it.',
            )
            .catch(() => undefined);
      },
    });
    const interrupted = await capture.recoverInterrupted();
    if (interrupted > 0)
      console.warn(`[backend] ${interrupted} recording(s) were cut off by a restart and closed`);
    capture.startTicking();
    console.log(`[backend] audio capture on: recordings go to ${config.recordingsDir}`);
  } else {
    console.warn(
      '[backend] RECORDINGS_DIR not set (or no database): recording is a state flag only, no audio is captured',
    );
  }
  // Notifications are stored first and pushed after; the records worker writes them too, so the relay
  // also runs on a timer. Reminders are checked once a minute.
  const relay = new NotificationRelay({
    schedule,
    sendToUser: (id, t, d) => hub.sendToUser(id, t, d),
  });
  relay.start();
  // Background tasks log their failures, at most once an hour each, instead of swallowing them (second review).
  const relayFailed = failureLog('pushing notifications');
  const remindersFailed = failureLog('session reminders');
  const reminders = new ScheduleService({
    store,
    schedule,
    onNotified: () => void relay.flush().catch(relayFailed),
  });
  setInterval(() => void reminders.sendDueReminders().catch(remindersFailed), 60_000).unref();
  // Forgotten recordings pause and stop themselves (0.8.1).
  setInterval(
    () =>
      void hub
        .enforceRecordingRules()
        .catch((error: unknown) => console.error('[recording] rules check failed', error)),
    15_000,
  ).unref();
  // Pictures nobody uses any more (replaced portraits, uploads never saved) are removed daily.
  if (media) {
    const sweeper = new AvatarSweeper(store, media);
    const sweep = () =>
      void sweeper
        .sweep()
        .then((n) => n > 0 && console.log(`[backend] removed ${n} unused portrait(s)`))
        .catch(failureLog('removing unused portraits'));
    setTimeout(sweep, 60_000).unref();
    setInterval(sweep, 24 * 3_600_000).unref();
    // Likewise the pictures and PDFs of handouts that are gone (a deleted campaign leaves its files behind).
    const handoutSweeper = new HandoutMediaSweeper(table, media);
    const sweepHandouts = () =>
      void handoutSweeper
        .sweep()
        .then((n) => n > 0 && console.log(`[backend] removed ${n} unused handout file(s)`))
        .catch(failureLog('removing unused handout files'));
    setTimeout(sweepHandouts, 90_000).unref();
    setInterval(sweepHandouts, 24 * 3_600_000).unref();
  }
  // Rows nobody can use any more (old sessions and links, read notifications, finished jobs) are deleted daily, so a
  // server that runs for years does not keep every one (24/7 review, 2026-12-12). Limits: rowPruner.ts.
  const pruner = new RowPruner({
    store,
    schedule,
    connections,
    ...(pool ? { jobs: new PostgresJobQueue(pool) } : {}),
  });
  const prune = () =>
    void pruner
      .prune()
      .then((r) => {
        const total = r.sessions + r.magicLinks + r.notifications + r.jobs + r.connections;
        if (total > 0) console.log('[backend] pruned old rows', r);
      })
      .catch((error: unknown) => console.error('[backend] pruning old rows failed', error));
  setTimeout(prune, 120_000).unref();
  setInterval(prune, 24 * 3_600_000).unref();
  // Keep the client update feed in step with GitHub releases (UPDATES_SOURCE): once shortly after start, then every
  // 6 hours. A failure (GitHub unreachable, a file that does not verify) is logged and the current feed keeps serving.
  if (config.updatesSync) {
    const syncOnce = () =>
      void syncFromConfig(config)
        .then((r) => {
          if (!r) return;
          console.log(
            `[backend] updates (${config.updatesSync?.source}): offering ${r.release ?? 'nothing new'}` +
              (r.downloaded.length ? `, downloaded ${r.downloaded.length} file(s)` : '') +
              (r.removed.length ? `, removed ${r.removed.join(', ')}` : ''),
          );
          for (const s of r.skipped) console.warn(`[backend] updates: skipped ${s}`);
        })
        .catch((error: unknown) =>
          console.warn(
            `[backend] updates sync failed: ${error instanceof Error ? error.message : String(error)}`,
          ),
        );
    setTimeout(syncOnce, 30_000).unref();
    setInterval(syncOnce, 6 * 3_600_000).unref();
  }
  // Optional D&D Beyond character sync: off unless the operator turns it on; refreshed hourly.
  const ddb = new DdbSyncService({
    store,
    campaigns: new CampaignService({ store }),
    enabled: config.ddbSync.enabled,
    ...(pool
      ? {
          stories: new PostgresPortraitStore(pool),
          enqueuePortraitRead: async (campaignId: string) =>
            void (await new PostgresJobQueue(pool).enqueue(
              { kind: PORTRAIT_READ_JOB, campaignId, dedupeQueuedOnly: true },
              Date.now(),
            )),
        }
      : {}),
    intervalMs: config.ddbSync.intervalHours * 3_600_000,
    ...(media ? { media } : {}),
    onChanged: (campaignId) =>
      void Promise.resolve(hub.announceRosterChanged(campaignId)).catch(() => undefined),
  });
  if (ddb.enabled) {
    const ddbFailed = failureLog('D&D Beyond sync');
    // Only where recordings are saved: a snapshot belongs to one. Never awaited, so it cannot delay a start or stop.
    if (capture) {
      const snapshotFailed = failureLog('character snapshot');
      // A rest or a level-up before the stop wipes the sheet, so it is also read while recording.
      startSheetReadings(hub.recording, ddb, snapshotFailed);
      snapshotParty = ({ campaignId, recordingId, event }) => {
        if (event !== 'STARTED' && event !== 'STOPPED') return;
        const phase = event === 'STARTED' ? 'start' : 'end';
        void ddb.snapshot(campaignId, recordingId, phase).catch(snapshotFailed);
      };
    }
    setInterval(() => void ddb.syncDue().catch(ddbFailed), 3_600_000).unref();
    console.log(
      `[backend] D&D Beyond sync on: linked characters refresh every ${config.ddbSync.intervalHours} h`,
    );
  }
  // Public status page data: coarse health of what the backend depends on.
  const statusProbes: StatusProbe[] = [];
  const dbPool = pool;
  if (dbPool)
    statusProbes.push({ name: 'database', run: async () => void (await dbPool.query('SELECT 1')) });
  const cache = valkey;
  if (cache) statusProbes.push({ name: 'valkey', run: async () => void (await cache.ping()) });
  statusProbes.push({
    name: 'livekit',
    run: async () => {
      const url = process.env.LIVEKIT_HEALTH_URL ?? config.liveKitApiUrl;
      const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (response.status >= 500) throw new Error(`status ${response.status}`);
    },
  });
  const status = new StatusService({
    probes: statusProbes,
    onlinePlayers: () => hub.presence.onlineUsers(),
    activeRecordings: () => hub.recording.activeCount(),
    processing: async () => processingLocation((await store.getSettings()).ai),
    load: measureLoad,
    ...((config.features?.ai ?? true)
      ? {
          ai: createAiStatus({
            settings: async () => (await store.getSettings()).ai,
            localAi: () => (pool ? readLocalAiStatus(pool) : Promise.resolve(null)),
          }),
        }
      : {}),
    ...(pool ? { jobs: new PostgresJobQueue(pool), localAi: () => readLocalAiStatus(pool) } : {}),
    // The disk holding recordings, or failing that the one holding the uploaded files (a Compose install keeps
    // recordings in another container, so the backend has no folder of its own for them).
    storage: () =>
      measureFirstDisk(
        [config.recordingsDir, config.mediaDir].filter((d): d is string => d !== undefined),
      ),
  });
  // The one SMTP transport: sign-in links and, if the operator set up mail, the weekly digest.
  const mailer = config.smtp
    ? createSmtpMailTransport(config.smtp.url, config.smtp.from, config.smtp.publicUrl)
    : undefined;
  if (mailer) {
    const digest = new DigestService({
      store,
      records,
      send: (to, content) => mailer.sendDigest(to, content),
      day: config.digest.day,
      hour: config.digest.hour,
    });
    // Hourly: it only does anything once the slot (default Friday 08:00) has passed and an account is owed one.
    const digestFailed = failureLog('weekly digest');
    setInterval(() => void digest.run().catch(digestFailed), 3_600_000).unref();
  }
  // Lore Import (0.9.1): a build that has ended is announced to the DM once (by email, if the server has mail), and
  // sources that were built and reviewed are archived and, after LORE_ARCHIVE_DAYS, deleted.
  const loreMailer = new LoreReadyMailer({
    store,
    lore,
    ...(mailer ? { send: (to, content) => mailer.sendLoreReady(to, content) } : {}),
  });
  const loreMailFailed = failureLog('Lore Import email');
  setInterval(() => void loreMailer.run().catch(loreMailFailed), 60_000).unref();
  const app = createApp({
    ...(pool ? { portraits: new PostgresPortraitStore(pool) } : {}),
    lore,
    onLoreService: (service) => {
      const sweepLore = () =>
        void service
          .sweep()
          .then(
            (n) => n > 0 && console.log(`[backend] removed ${n} archived Lore Import source(s)`),
          )
          .catch(failureLog('tidying Lore Import'));
      setTimeout(sweepLore, 150_000).unref();
      setInterval(sweepLore, 24 * 3_600_000).unref();
    },
    ...(pool
      ? {
          loreEnqueue: async (campaignId: string, job: 'build' | 'read' | 'links') =>
            void (await new PostgresJobQueue(pool).enqueue(
              // A read job takes every file waiting when it runs, so one queued behind another is enough.
              {
                kind: `lore-${job}`,
                campaignId,
                ...(job === 'build' ? {} : { dedupeQueuedOnly: true }),
              },
              Date.now(),
            )),
          loreLinksPending: async (campaignId: string) =>
            (
              await pool.query(
                `SELECT 1 FROM jobs WHERE kind = 'lore-links' AND campaign_id = $1
                    AND state IN ('queued', 'running') LIMIT 1`,
                [campaignId],
              )
            ).rowCount !== 0,
        }
      : {}),
    config,
    store,
    ddb,
    status,
    ...(mailer ? { sender: mailer } : {}),
    realtime: hub,
    recording: hub.recording,
    persistRecording: async (change) => capture?.persist(change),
    records,
    devMode: config.devMode,
    onVoiceEffect: (campaignId, accountId, voice) =>
      capture?.onVoiceEffect(campaignId, accountId, voice),
    ...(pool ? { jobs: new PostgresJobQueue(pool) } : {}),
    table,
    ...(liveIndex ? { liveIndex } : {}),
    ...(recall ? { recall } : {}),
    ...(search ? { search } : {}),
    ...(usage ? { usage } : {}),
    sounds,
    schedule,
    onNotified: () => void relay.flush().catch(relayFailed),
    ...(media ? { media } : {}),
  });
  const server = createServer(app);
  const trusted = app.get('trust proxy fn') as (address: string, hop: number) => boolean;
  attachWebSocketServer(server, hub, { trustProxy: (address) => trusted(address, 0) });

  server.listen(config.port, () => {
    console.log(`backend listening on :${config.port} (REST /api, WebSocket /ws)`);
  });

  // Node as PID 1 ignores SIGTERM unless a handler exists, so `docker stop` waited its full 10 seconds and then
  // killed the process. Stop taking connections, drop the open ones (clients reconnect and resume, exactly as
  // after any restart), close the database pool, and leave; a hard exit follows if that takes more than 5 s.
  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`${signal}: shutting down`);
    setTimeout(() => process.exit(0), 5000).unref();
    server.close(() => {
      void Promise.resolve(usage?.close())
        .catch(() => undefined)
        .then(() => pool?.end())
        .finally(() => process.exit(0));
    });
    server.closeAllConnections();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
