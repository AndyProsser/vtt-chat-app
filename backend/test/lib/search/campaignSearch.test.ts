import { MemoryPassageStore, type Embedder, type PassageInput } from '@vtt-chat-app/ai';
import { DEFAULT_AI_SETTINGS, setAiSetting, type AiSettings } from '@vtt-chat-app/shared';
import { beforeEach, describe, expect, it } from 'vitest';

import { MemoryRecallStore } from '../../../src/lib/recall/recallStore.js';
import { CampaignSearch } from '../../../src/lib/search/campaignSearch.js';

const MODEL = 'snowflake-arctic-embed:xs';
const axis = (k: number): number[] => {
  const v = Array.from({ length: 256 }, (_, i) => (i === k ? 1 : 0.01));
  const len = Math.hypot(...v);
  return v.map((x) => x / len);
};
const TOPIC: Record<string, number> = { trader: 3, peddler: 3, rain: 10 };
const topicOf = (text: string) =>
  axis(Object.entries(TOPIC).find(([w]) => text.toLowerCase().includes(w))?.[1] ?? 20);
const embedder: Embedder = {
  model: MODEL,
  where: 'local',
  embedDocuments: async (texts) => texts.map(topicOf),
  embedQuery: async (text) => topicOf(text),
};

const C = 'c1';
let settings: AiSettings;
let passages: MemoryPassageStore;
let recall: MemoryRecallStore;
let search: CampaignSearch;

async function put(over: Partial<PassageInput>) {
  const text = over.text ?? 'the party walked on in the rain';
  await passages.replace(
    C,
    { source: over.source ?? 'transcript', ref: over.ref ?? undefined } as never,
    [
      {
        campaignId: C,
        source: 'transcript',
        recordingId: null,
        atMs: null,
        ref: null,
        label: 'Session 1',
        visibility: 'table',
        audience: 'dm',
        sourceIds: [],
        embedding: topicOf(text),
        model: MODEL,
        ...over,
        text,
      },
    ],
  );
}

beforeEach(async () => {
  settings = DEFAULT_AI_SETTINGS;
  passages = new MemoryPassageStore();
  recall = new MemoryRecallStore();
  recall.indexed.set(C, MODEL);
  search = new CampaignSearch({
    passages,
    recall,
    embedder,
    settings: async () => settings,
    now: () => 1000,
  });
  for (let i = 0; i < 30; i++)
    await put({ source: 'dm-notes', ref: `n${i}`, text: `the party walked on in the rain ${i}` });
  await put({ source: 'transcript', text: 'Osric the peddler said his name was Osric' });
  await put({
    source: 'tale',
    ref: 'session:',
    audience: 'members',
    text: 'The party met a peddler named Osric',
  });
  await put({ source: 'dm-summary', ref: 'brief', text: 'Osric knows the secret of the bell' });
  await passages.refreshLexemes(C);
});

const sources = (r: { words: { source: string }[]; related: { source: string }[] }) =>
  [...r.words, ...r.related].map((p) => p.source);

describe('CampaignSearch: who may read what', () => {
  it('lets the DM find the transcript, the DM brief and the tale', async () => {
    const r = await search.find({ campaignId: C, viewer: 'dm', q: 'Osric' });
    expect(new Set(r.words.map((p) => p.source))).toEqual(
      new Set(['transcript', 'dm-summary', 'tale']),
    );
  });

  it('lets a member find the tale and nothing else, by words and by meaning', async () => {
    const r = await search.find({ campaignId: C, viewer: 'member', q: 'Osric' });
    expect(sources(r)).toEqual(['tale']);
    const meaning = await search.find({ campaignId: C, viewer: 'member', q: 'trader' });
    expect(sources(meaning).every((s) => s === 'tale')).toBe(true);
  });

  it('lets a member find nothing in a campaign whose only text is the DM’s', async () => {
    const r = await search.find({ campaignId: C, viewer: 'member', q: 'rain' });
    expect(r.words).toEqual([]);
    expect(r.related.every((p) => p.source === 'tale')).toBe(true);
  });

  it('never returns another campaign’s passages', async () => {
    const r = await search.find({ campaignId: 'someone-else', viewer: 'dm', q: 'Osric' });
    expect(sources(r)).toEqual([]);
  });

  it('still finds words when Recall is off, and never asks the embedder', async () => {
    settings = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.recall.enabled', 'false');
    let asked = 0;
    search = new CampaignSearch({
      passages,
      recall,
      embedder: {
        ...embedder,
        embedQuery: async () => {
          asked++;
          return [];
        },
      },
      settings: async () => settings,
    });
    const dm = await search.find({ campaignId: C, viewer: 'dm', q: 'Osric' });
    expect(new Set(sources(dm))).toEqual(new Set(['transcript', 'dm-summary', 'tale']));
    expect((await search.find({ campaignId: C, viewer: 'member', q: 'Osric' })).words).toHaveLength(
      1,
    );
    expect(asked).toBe(0);
    expect(dm.related).toEqual([]);
  });

  it('answers by words when the model is restarting', async () => {
    search = new CampaignSearch({
      passages,
      recall,
      embedder: {
        ...embedder,
        embedQuery: async () => {
          throw new Error('ollama is restarting');
        },
      },
      settings: async () => settings,
    });
    const r = await search.find({ campaignId: C, viewer: 'dm', q: 'Osric' });
    expect(r.words.length).toBeGreaterThan(0);
  });

  it('finds nothing, without an error, in a campaign with no index yet', async () => {
    const r = await search.find({ campaignId: 'fresh', viewer: 'member', q: 'Osric' });
    expect(r).toEqual({ words: [], related: [], meaning: false, vector: null });
  });

  it('marks the words it found, in the same snippet the History list shows', async () => {
    const r = await search.find({ campaignId: C, viewer: 'member', q: 'Osric' });
    expect(r.words[0]!.snippet).toContain('<mark>Osric</mark>');
  });

  it('asks the worker to give way while it embeds, and not when it only reads words', async () => {
    await search.find({ campaignId: C, viewer: 'dm', q: 'Osric' });
    expect(recall.activeUntil).toBe(1000 + 120_000);
    recall.activeUntil = 0;
    recall.indexed.set(C, 'older-model');
    await search.find({ campaignId: C, viewer: 'dm', q: 'Osric' });
    expect(recall.activeUntil).toBe(0);
  });
});
