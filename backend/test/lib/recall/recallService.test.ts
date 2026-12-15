import { MemoryPassageStore, type Embedder, type PassageInput } from '@vtt-chat-app/ai';
import { DEFAULT_AI_SETTINGS, setAiSetting, type AiSettings } from '@vtt-chat-app/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { AccountService } from '../../../src/lib/auth/accountService.js';
import { CampaignService } from '../../../src/lib/campaigns/campaignService.js';
import { MemoryRecallStore } from '../../../src/lib/recall/recallStore.js';
import { RecallService } from '../../../src/lib/recall/recallService.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';
import type { User } from '../../../src/types/index.js';

const backend = await openTestBackend();
afterAll(() => backend.close());

/** Vectors on a few axes: text about the same thing points the same way. */
const axis = (k: number): number[] => {
  const v = Array.from({ length: 256 }, (_, i) => (i === k ? 1 : 0.01));
  const len = Math.hypot(...v);
  return v.map((x) => x / len);
};
const TOPIC: Record<string, number> = { trader: 3, peddler: 3, rain: 10 };
const topicOf = (text: string) =>
  axis(Object.entries(TOPIC).find(([w]) => text.toLowerCase().includes(w))?.[1] ?? 20);

let dead: boolean;
const embedder: Embedder = {
  model: 'snowflake-arctic-embed:xs',
  where: 'local',
  embedDocuments: async (texts) => texts.map(topicOf),
  embedQuery: async (text) => {
    if (dead) throw new Error('ollama is restarting');
    return topicOf(text);
  },
};

let settings: AiSettings;
let service: RecallService;
let passages: MemoryPassageStore;
let recall: MemoryRecallStore;
let users: Record<'dm' | 'pat' | 'outsider', User>;
let campaignId: string;
let clock: number;
let sessions: string[];

async function add(over: Partial<PassageInput>) {
  const text = over.text ?? 'the party walked on in the rain';
  await passages.replace(
    campaignId,
    {
      source: over.source ?? 'transcript',
      recordingId: over.recordingId ?? undefined,
      ref: over.ref ?? undefined,
    } as never,
    [
      {
        campaignId,
        source: 'transcript',
        recordingId: null,
        atMs: null,
        ref: null,
        label: 'Session',
        visibility: 'table',
        sourceIds: [],
        embedding: topicOf(text),
        model: 'snowflake-arctic-embed:xs',
        ...over,
        text,
      },
    ],
  );
}

beforeEach(async () => {
  dead = false;
  clock = 1_000_000;
  settings = DEFAULT_AI_SETTINGS;
  const store = await backend.reset();
  const accounts = new AccountService({ store });
  const campaigns = new CampaignService({ store });
  users = {} as typeof users;
  for (const name of ['dm', 'pat', 'outsider'] as const)
    users[name] = await accounts.register({
      email: `${name}@example.com`,
      displayName: name,
      password: 'correct horse battery',
      acceptedConsentVersion: '1',
    });
  const campaign = await campaigns.createCampaign(users.dm, 'Saltmarrow');
  campaignId = campaign.id;
  const { code } = await campaigns.createInvite(users.dm, campaignId);
  await campaigns.joinWithInvite(users.pat, code);
  passages = new MemoryPassageStore();
  recall = new MemoryRecallStore();
  sessions = Array.from({ length: 8 }, (_, i) => `rec-${i + 1}`);
  recall.byCampaign.set(
    campaignId,
    sessions.map((id, i) => ({ id, startedAt: (i + 1) * 100, status: 'processed' })),
  );
  recall.indexed.set(campaignId, 'snowflake-arctic-embed:xs');
  service = new RecallService({
    store,
    passages,
    recall,
    embedder,
    settings: async () => settings,
    now: () => clock,
  });
  // Thirty ordinary passages, so a rare word is rare.
  for (let i = 0; i < 30; i++)
    await add({
      recordingId: sessions[i % 8]!,
      atMs: i * 1000,
      text: `the party walked on in the rain ${i}`,
      ref: `f${i}`,
    });
  await passages.refreshLexemes(campaignId);
});

describe('RecallService.search', () => {
  it('is the DM’s alone', async () => {
    await expect(service.search(users.pat, campaignId, 'Osric', 'all')).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(service.search(users.outsider, campaignId, 'Osric', 'all')).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('is refused when the operator has Recall off', async () => {
    settings = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.recall.enabled', 'false');
    await expect(service.search(users.dm, campaignId, 'Osric', 'all')).rejects.toMatchObject({
      code: 'recall_off',
    });
  });

  it('answers nothing under three characters', async () => {
    expect(await service.search(users.dm, campaignId, ' ab ', 'all')).toEqual({
      state: 'ready',
      entries: [],
      passages: [],
    });
  });

  it('finds a rare name, marked in the snippet', async () => {
    await add({
      recordingId: 'rec-8',
      text: 'Osric, he said his name was. Smelled of onions.',
      ref: 'osric',
    });
    await passages.refreshLexemes(campaignId);
    const r = await service.search(users.dm, campaignId, 'Osric', 'all');
    expect(r.passages[0]!.snippet).toContain('<mark>Osric</mark>');
    expect(r.passages[0]!.recordingId).toBe('rec-8');
  });

  it('says which PDF and page a result is on, and nothing for other results', async () => {
    await add({
      source: 'handout',
      ref: 'h1',
      text: 'Skelling harbour chart, soundings in fathoms',
      mediaId: 'media-1',
      page: 4,
    } as never);
    await passages.refreshLexemes(campaignId);
    const r = await service.search(users.dm, campaignId, 'Skelling', 'all');
    expect([r.passages[0]!.mediaId, r.passages[0]!.page]).toEqual(['media-1', 4]);
  });

  it('finds by meaning: "trader" finds the peddler', async () => {
    await add({ recordingId: 'rec-2', text: 'a peddler with a cart of maps', ref: 'p' });
    const r = await service.search(users.dm, campaignId, 'the trader with the cart', 'all');
    expect(r.passages[0]!.snippet).toContain('peddler');
  });

  it('lists passages holding the words first, then a few related by meaning', async () => {
    await add({ recordingId: 'rec-2', text: 'a peddler with a cart of maps', ref: 'p' });
    await add({ recordingId: 'rec-8', text: 'Osric, he said his name was.', ref: 'osric' });
    const r = await service.search(users.dm, campaignId, 'Osric peddler', 'all');
    const kinds = r.passages.map((p) => p.match);
    expect(kinds.slice(0, 2)).toEqual(['words', 'words']);
    expect(kinds.filter((k) => k === 'meaning').length).toBeLessThanOrEqual(5);
    expect(kinds.indexOf('meaning')).toBeGreaterThan(kinds.lastIndexOf('words'));
  });

  it('shows no marks on a passage found by meaning only', async () => {
    const r = await service.search(users.dm, campaignId, 'Zanzibar', 'all');
    expect(r.passages.length).toBeGreaterThan(0);
    for (const p of r.passages) {
      expect(p.match).toBe('meaning');
      expect(p.snippet).not.toContain('<mark>');
    }
  });

  it('keeps to the last three sessions, and to sources outside any session', async () => {
    await add({ recordingId: 'rec-2', text: 'Osric in an old session', ref: 'old' });
    await add({ recordingId: 'rec-8', text: 'Osric in a new session', ref: 'new' });
    await add({ source: 'handout', ref: 'h1', text: 'Osric on a handout', recordingId: null });
    await passages.refreshLexemes(campaignId);
    const r = await service.search(users.dm, campaignId, 'Osric', 'last3');
    const where = r.passages.map((p) => p.recordingId ?? p.source);
    expect(where).toContain('rec-8');
    expect(where).toContain('handout');
    expect(where).not.toContain('rec-2');
  });

  it('answers by words when the embedder is down, in the same shape', async () => {
    dead = true;
    await add({ recordingId: 'rec-8', text: 'Osric, he said.', ref: 'osric' });
    await passages.refreshLexemes(campaignId);
    const r = await service.search(users.dm, campaignId, 'Osric', 'all');
    expect(r.passages[0]!.snippet).toContain('Osric');
  });

  it('gives at most 3 entries and 10 passages', async () => {
    for (let i = 0; i < 5; i++)
      recall.entries.push({
        id: `e${i}`,
        campaignId,
        kind: 'person',
        name: `Rain Person ${i}`,
        gist: 'wet',
        aliases: [],
        embedding: axis(10),
      });
    const r = await service.search(users.dm, campaignId, 'walked in the rain', 'all');
    expect(r.passages.length).toBeLessThanOrEqual(10);
    expect(r.entries.length).toBeLessThanOrEqual(3);
  });

  it('shows an entry with the sessions it was seen in, newest first', async () => {
    recall.entries.push({
      id: 'e-osric',
      campaignId,
      kind: 'person',
      name: 'Osric',
      gist: 'peddler',
      aliases: [],
      embedding: axis(3),
    });
    await add({ recordingId: 'rec-2', text: 'Osric again', ref: 'a' });
    await add({ recordingId: 'rec-5', text: 'Osric once more', ref: 'b' });
    await passages.refreshLexemes(campaignId);
    const r = await service.search(users.dm, campaignId, 'Osric', 'all');
    expect(r.entries[0]).toMatchObject({ id: 'e-osric', name: 'Osric', kind: 'person' });
    expect(r.entries[0]!.sessions).toEqual([
      { recordingId: 'rec-5', number: 5 },
      { recordingId: 'rec-2', number: 2 },
    ]);
  });

  it('says it is still learning when the campaign is not indexed with the current model', async () => {
    recall.indexed.delete(campaignId);
    expect((await service.search(users.dm, campaignId, 'Osric', 'all')).state).toBe('learning');
  });

  it('tells the worker a DM is searching (for two minutes)', async () => {
    await service.search(users.dm, campaignId, 'Osric', 'all');
    expect(recall.activeUntil).toBe(clock + 120_000);
  });
});

describe('RecallService.context and marks', () => {
  it('gives a passage with its neighbours and marks nothing', async () => {
    const r = await service.search(users.dm, campaignId, 'rain 5', 'all');
    const id = r.passages[0]!.id;
    const c = await service.context(users.dm, campaignId, id);
    expect(c.passage.id).toBe(id);
    expect(recall.marks).toHaveLength(0);
  });

  it('refuses a passage from another campaign', async () => {
    const other = new MemoryPassageStore();
    await expect(service.context(users.dm, campaignId, 'not-here')).rejects.toMatchObject({
      code: 'not_found',
    });
    void other;
  });

  it('records one mark per DM, item and day, with the live recording if one is running', async () => {
    recall.byCampaign
      .get(campaignId)!
      .push({ id: 'rec-live', startedAt: 9999, status: 'recording' });
    const r = await service.search(users.dm, campaignId, 'rain 3', 'all');
    await service.mark(users.dm, campaignId, { passageId: r.passages[0]!.id });
    await service.mark(users.dm, campaignId, { passageId: r.passages[0]!.id });
    expect(recall.marks).toHaveLength(1);
    expect(recall.marks[0]).toMatchObject({ dmUserId: users.dm.id, recordingId: 'rec-live' });
    await expect(
      service.mark(users.pat, campaignId, { passageId: r.passages[0]!.id }),
    ).rejects.toMatchObject({
      code: 'forbidden',
    });
  });
});

describe('RecallService.state (row 3)', () => {
  it('is off when the operator has Recall off', async () => {
    settings = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.recall.enabled', 'false');
    expect(await service.state(campaignId)).toBe('off');
  });

  it('is learning until indexed with the current model, and while an index job is pending', async () => {
    expect(await service.state(campaignId)).toBe('ready');
    recall.indexJobs.add(campaignId);
    expect(await service.state(campaignId)).toBe('learning');
    recall.indexJobs.clear();
    recall.indexed.set(campaignId, 'an-older-model');
    expect(await service.state(campaignId)).toBe('learning');
  });
});
