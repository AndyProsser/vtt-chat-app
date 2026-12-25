/**
 * What the usage counters count (0.8.2, phase 2). Only a route listed here is counted, and only when it answered
 * with success. Each entry names the router file and path as `shared/protocol.contract.json` lists them, so a test can
 * tell when a rename has quietly stopped a count. Names are for the operator: they say what was done, never to what.
 */
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface Entry {
  file: string;
  method: Method;
  /** The route as the router declares it, under its mount. */
  path: string;
  feature: string;
}

/** Where each router is mounted. */
export const MOUNTS: Record<string, string> = {
  'recallRoutes.ts': '/api/campaigns/:id/recall',
  'recordsRoutes.ts': '/api/campaigns/:id/recordings',
  'handoutRoutes.ts': '/api/campaigns/:id/handouts',
  'lootRoutes.ts': '/api/campaigns/:id/loot',
  'gmNotesRoutes.ts': '/api/campaigns/:id/gm',
  'scheduleRoutes.ts': '/api/campaigns/:id/sessions',
  'campaignRoutes.ts': '/api/campaigns',
  'loreRoutes.ts': '/api/campaigns/:id/lore',
};

export const FEATURE_ENTRIES: Entry[] = [
  { file: 'recallRoutes.ts', method: 'GET', path: '/', feature: 'recall.search' },
  { file: 'recallRoutes.ts', method: 'GET', path: '/passages/:passageId', feature: 'recall.open' },
  { file: 'recallRoutes.ts', method: 'POST', path: '/marks', feature: 'recall.mark' },
  { file: 'recordsRoutes.ts', method: 'GET', path: '/', feature: 'history.list' },
  { file: 'recordsRoutes.ts', method: 'GET', path: '/search', feature: 'history.search' },
  { file: 'recordsRoutes.ts', method: 'GET', path: '/:recordingId', feature: 'history.session' },
  {
    file: 'recordsRoutes.ts',
    method: 'GET',
    path: '/:recordingId/transcript',
    feature: 'history.transcript',
  },
  { file: 'handoutRoutes.ts', method: 'POST', path: '/', feature: 'handout.create' },
  { file: 'handoutRoutes.ts', method: 'POST', path: '/upload', feature: 'handout.create' },
  { file: 'handoutRoutes.ts', method: 'POST', path: '/:handoutId/show', feature: 'handout.show' },
  {
    file: 'handoutRoutes.ts',
    method: 'POST',
    path: '/:handoutId/share-party',
    feature: 'handout.share-party',
  },
  { file: 'lootRoutes.ts', method: 'POST', path: '/', feature: 'loot.drop' },
  { file: 'lootRoutes.ts', method: 'POST', path: '/batch', feature: 'loot.drop' },
  { file: 'lootRoutes.ts', method: 'POST', path: '/roll', feature: 'loot.roll' },
  { file: 'lootRoutes.ts', method: 'POST', path: '/:itemId/claim', feature: 'loot.claim' },
  { file: 'gmNotesRoutes.ts', method: 'PUT', path: '/notes', feature: 'dm-notes.save' },
  { file: 'gmNotesRoutes.ts', method: 'POST', path: '/notes/files', feature: 'dm-notes.upload' },
  { file: 'gmNotesRoutes.ts', method: 'GET', path: '/glossary', feature: 'glossary.open' },
  { file: 'gmNotesRoutes.ts', method: 'POST', path: '/glossary', feature: 'glossary.add' },
  {
    file: 'gmNotesRoutes.ts',
    method: 'POST',
    path: '/glossary/:termId/approve',
    feature: 'glossary.approve',
  },
  { file: 'loreRoutes.ts', method: 'POST', path: '/sources', feature: 'lore.add' },
  { file: 'loreRoutes.ts', method: 'POST', path: '/build', feature: 'lore.build' },
  { file: 'loreRoutes.ts', method: 'POST', path: '/links', feature: 'lore.links' },
  { file: 'loreRoutes.ts', method: 'POST', path: '/sources/:sourceId/read', feature: 'lore.add' },
  { file: 'loreRoutes.ts', method: 'POST', path: '/review/:itemId', feature: 'lore.answer' },
  { file: 'scheduleRoutes.ts', method: 'POST', path: '/', feature: 'schedule.create' },
  { file: 'scheduleRoutes.ts', method: 'PUT', path: '/:sessionId/rsvp', feature: 'schedule.rsvp' },
  { file: 'campaignRoutes.ts', method: 'POST', path: '/', feature: 'campaign.create' },
  { file: 'campaignRoutes.ts', method: 'POST', path: '/join', feature: 'campaign.join' },
  { file: 'campaignRoutes.ts', method: 'POST', path: '/:id/dm-swap', feature: 'campaign.dm-swap' },
  { file: 'campaignRoutes.ts', method: 'POST', path: '/:id/invites', feature: 'campaign.invite' },
  { file: 'campaignRoutes.ts', method: 'POST', path: '/:id/voice-token', feature: 'voice.join' },
  { file: 'campaignRoutes.ts', method: 'GET', path: '/:id/chat', feature: 'chat.history' },
  {
    file: 'campaignRoutes.ts',
    method: 'POST',
    path: '/:id/characters',
    feature: 'character.create',
  },
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A path with every id and every `:param` as `:id`, so a request and a declared route compare equal. */
const shape = (path: string): string =>
  path
    .split('/')
    .map((part) => (part.startsWith(':') || UUID.test(part) ? ':id' : part))
    .join('/')
    .replace(/\/+$/, '');

const TABLE = new Map(
  FEATURE_ENTRIES.map((e) => [
    `${e.method} ${shape(MOUNTS[e.file]! + (e.path === '/' ? '' : e.path))}`,
    e.feature,
  ]),
);

/** The recording actions counted, as `recording.start` and so on. */
const RECORDING_ACTIONS = new Set(['start', 'pause', 'resume', 'stop']);

export interface FeatureHit {
  feature: string;
  campaignId: string | null;
}

/** Which feature, if any, a request is a use of. `url` may carry a query; `body` is the parsed JSON body, if any. */
export function featureOf(method: string, url: string, body: unknown): FeatureHit | null {
  const path = url.split('?')[0]!;
  const campaign = /^\/api\/campaigns\/([^/]+)/.exec(path)?.[1];
  const campaignId = campaign !== undefined && UUID.test(campaign) ? campaign : null;
  const key = `${method.toUpperCase()} ${shape(path)}`;
  const listed = TABLE.get(key);
  if (listed !== undefined) return { feature: listed, campaignId };
  if (key === 'POST /api/campaigns/:id/recording') {
    const action = (body as { action?: unknown } | null | undefined)?.action;
    if (typeof action === 'string' && RECORDING_ACTIONS.has(action))
      return { feature: `recording.${action}`, campaignId };
  }
  return null;
}

/** The searches whose answer can be empty, and what an empty one is called. */
export const EMPTY_OUTCOMES: Record<string, string> = {
  'recall.search': 'recall.search.empty',
  'history.search': 'history.search.empty',
};

/** True when a search's JSON answer found nothing. */
export function foundNothing(feature: string, answer: unknown): boolean {
  const a = answer as { hits?: unknown[]; passages?: unknown[]; entries?: unknown[] } | null;
  if (feature === 'history.search') return Array.isArray(a?.hits) && a.hits.length === 0;
  if (feature === 'recall.search')
    return (
      Array.isArray(a?.passages) &&
      a.passages.length === 0 &&
      Array.isArray(a?.entries) &&
      a.entries.length === 0
    );
  return false;
}

/** Frames the live connection counts. `stats.report`, `audio.state`, `speaking.set` and `resume` are never counted. */
const FRAME_FEATURES: Record<string, string> = {
  'sound.play': 'soundboard.play',
  'scene.start': 'soundboard.scene',
  'party.create': 'party.create',
  'party.move': 'party.move',
  'player.mute': 'player.mute',
  'table.hangup': 'session.end',
  'recording.ack': 'recording.ack',
};

/** Which feature, if any, an accepted socket frame is a use of. */
export function frameFeature(type: string, data: unknown): string | null {
  if (type === 'chat.message')
    return (data as { to?: unknown } | null)?.to === undefined ? 'chat.send' : 'chat.whisper';
  return FRAME_FEATURES[type] ?? null;
}

/** Every feature name that can be counted, for "nobody used these". Recording actions and empty searches included. */
export const ALL_FEATURES: string[] = [
  ...new Set([
    ...FEATURE_ENTRIES.map((e) => e.feature),
    ...[...RECORDING_ACTIONS].map((a) => `recording.${a}`),
    ...Object.values(EMPTY_OUTCOMES),
    ...Object.values(FRAME_FEATURES),
    'chat.send',
    'chat.whisper',
  ]),
].sort();
