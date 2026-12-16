import { DEFAULT_AI_SETTINGS, setAiSetting, type AiSettings } from '@vtt-chat-app/shared';
import { describe, expect, it } from 'vitest';

import type { Embedder } from '../../../src/lib/recall/embeddings.js';
import {
  createIndexPassagesHandler,
  INDEX_PASSAGES_JOB,
  INDEX_TALES_JOB,
} from '../../../src/lib/recall/indexJob.js';
import { MemoryPassageStore } from '../../../src/lib/recall/passageStore.js';
import { MemoryRecallSources } from '../../../src/lib/recall/sources.js';
import type { Job } from '../../../src/types/index.js';

const unit = (seed: number): number[] => {
  const v = Array.from({ length: 256 }, (_, i) => Math.sin(seed + i));
  const len = Math.hypot(...v);
  return v.map((x) => x / len);
};

function fakeEmbedder(where: 'local' | 'remote' = 'local') {
  const embedded: string[] = [];
  const e: Embedder = {
    model: where === 'remote' ? 'arctic' : 'snowflake-arctic-embed:xs',
    where,
    embedDocuments: async (texts) => {
      embedded.push(...texts);
      return texts.map((t) => unit(t.length));
    },
    embedQuery: async (t) => unit(t.length),
  };
  return { e, embedded };
}

const job = (over: Partial<Job>): Job => ({
  id: 'j1',
  kind: INDEX_PASSAGES_JOB,
  recordingId: null,
  campaignId: null,
  state: 'running',
  attempts: 1,
  maxAttempts: 5,
  runAfter: 0,
  lockedUntil: null,
  lastError: null,
  createdAt: 0,
  updatedAt: 0,
  ...over,
});

function setup(
  opts: {
    evidence?: { refresh(campaignId: string): Promise<unknown> };
    settings?: AiSettings;
    where?: 'local' | 'remote';
    pdf?: (id: string) => Promise<string>;
  } = {},
) {
  const passages = new MemoryPassageStore();
  const sources = new MemoryRecallSources();
  const { e, embedded } = fakeEmbedder(opts.where);
  const log: string[] = [];
  const handler = createIndexPassagesHandler({
    passages,
    sources,
    ...(opts.evidence ? { evidence: opts.evidence } : {}),
    embedder: async () => e,
    settings: async () => opts.settings ?? DEFAULT_AI_SETTINGS,
    pdfText: opts.pdf ?? (async () => 'Text from a PDF about Skelling.'),
    now: () => 1000,
    sleep: async () => {
      sources.voice = 0; // the game ends while the job waits
    },
    log: (m) => log.push(m),
  });
  sources.campaigns.set('c1', {
    dmNotes: '## NPCs\n\nOsric sells maps.\n\n## Secrets\n\nThe bell is cursed.',
    dmNoteFileIds: ['pdf-notes'],
    handouts: [
      {
        id: 'h-party',
        title: 'The Skelling map',
        body: 'Drawn on sailcloth.',
        tags: ['map'],
        toParty: true,
        pdfMediaIds: [],
      },
      {
        id: 'h-one',
        title: 'A private letter',
        body: 'For Ghorrim only.',
        tags: [],
        toParty: false,
        pdfMediaIds: ['pdf-h'],
      },
    ],
    chat: [
      { id: 'm1', at: 60_000, name: 'Pat', text: 'hello', recordingId: 'r1', atMs: 40_000 },
      { id: 'm2', at: 61_000, name: 'Dee', text: 'welcome', recordingId: 'r1', atMs: 41_000 },
    ],
    recordingIds: ['r1'],
    terms: [{ id: 't1', text: 'Osric Fennwater; Osric; ghost bell-ringer' }],
  });
  sources.recordings.set('r1', {
    campaignId: 'c1',
    recordingId: 'r1',
    number: 1,
    lines: [
      { trackId: 'pub-a', speaker: 'Al', startMs: 0, text: 'Osric, he said his name was.' },
      { trackId: 'pub-b', speaker: 'Bea', startMs: 1000, text: 'Smelled of onions.' },
    ],
    notes: '#### Events\n\n- Met Osric at the market.',
    dmSummary: '- **Osric**: knows about the bell.',
    tales: [
      { kind: 'session', subject: '', text: '# The Bell\n\nThe party rang the bell at Skelling.' },
    ],
  });
  return { handler, passages, sources, embedded, log };
}

const all = async (passages: MemoryPassageStore, campaignId = 'c1') => {
  const r = await passages.hybrid(campaignId, 'x', unit(1), 'snowflake-arctic-embed:xs', {}, 1000);
  return passages.get(r.vector);
};

describe('the index-passages job', () => {
  it('re-indexing unchanged files reuses their vectors and embeds only what changed', async () => {
    const { handler, sources, embedded } = setup();
    const { INDEX_FILES_JOB } = await import('../../../src/lib/recall/indexJob.js');
    await handler.run(job({ kind: INDEX_FILES_JOB, campaignId: 'c1' }));
    const first = embedded.length;
    expect(first).toBeGreaterThan(0);
    await handler.run(job({ kind: INDEX_FILES_JOB, campaignId: 'c1' }));
    expect(embedded.length).toBe(first); // nothing changed: nothing embedded
    sources.campaigns.get('c1')!.dmNotes += '\n\n## Places\n\nThe lighthouse is dark.';
    await handler.run(job({ kind: INDEX_FILES_JOB, campaignId: 'c1' }));
    const added = embedded.slice(first);
    expect(added.length).toBeGreaterThan(0);
    expect(added.length).toBeLessThan(first);
    expect(added.some((t) => t.includes('lighthouse'))).toBe(true);
  });

  it('indexes a recording: transcript windows for the table, notes for the table, the brief for the DM', async () => {
    const { handler, passages } = setup();
    await handler.run(job({ recordingId: 'r1' }));
    const got = await all(passages);
    const by = (s: string) => got.filter((p) => p.source === s);
    expect(by('transcript')).toHaveLength(1);
    expect(by('transcript')[0]).toMatchObject({
      visibility: 'table',
      label: 'Session 1 · 0:00:00',
      recordingId: 'r1',
    });
    expect(by('notes')[0]!.visibility).toBe('table');
    expect(by('dm-summary')[0]!.visibility).toBe('dm');
  });

  it('replaces a recording’s passages when run again', async () => {
    const { handler, passages } = setup();
    await handler.run(job({ recordingId: 'r1' }));
    const first = (await all(passages)).length;
    await handler.run(job({ recordingId: 'r1' }));
    expect(await all(passages)).toHaveLength(first);
  });

  it('indexes a campaign: DM Notes and its PDFs for the DM, handouts by who they were shared with, table chat', async () => {
    const { handler, passages, sources } = setup();
    await handler.run(job({ campaignId: 'c1' }));
    const got = await all(passages);
    const of = (s: string) => got.filter((p) => p.source === s);
    expect(of('dm-notes').every((p) => p.visibility === 'dm')).toBe(true);
    expect(
      of('dm-notes')
        .map((p) => p.text)
        .join(' '),
    ).toContain('Text from a PDF');
    expect(of('handout').find((p) => p.ref === 'h-party')!.visibility).toBe('table');
    expect(of('handout').find((p) => p.ref === 'h-one')!.visibility).toBe('dm');
    expect(of('chat')).toHaveLength(1); // two lines in one minute
    expect(of('transcript')).toHaveLength(1); // its recordings too
    expect(sources.termEmbeddings.get('t1')).toHaveLength(256);
    expect(sources.states.get('c1')).toEqual({
      model: 'snowflake-arctic-embed:xs',
      dimensions: 256,
    });
  });

  it('indexes each PDF page as its own passage that knows its file and page', async () => {
    const { handler, passages } = setup({
      pdf: async () => 'First page about Skelling.\fSecond page about a trader.\f',
    });
    await handler.run(job({ campaignId: 'c1' }));
    const got = await all(passages);
    const pages = (src: string) =>
      got
        .filter((p) => p.source === src && p.page !== null)
        .map((p) => [p.mediaId, p.page, p.text.trim()]);
    expect(pages('handout')).toEqual([
      ['pdf-h', 1, 'First page about Skelling.'],
      ['pdf-h', 2, 'Second page about a trader.'],
    ]);
    expect(pages('dm-notes')).toEqual([
      ['pdf-notes', 1, 'First page about Skelling.'],
      ['pdf-notes', 2, 'Second page about a trader.'],
    ]);
    // Everything else has no page.
    expect(
      got.filter((p) => p.source === 'chat').every((p) => p.page === null && p.mediaId === null),
    ).toBe(true);
  });

  it('stores the configured model name, even when a remote with another tag did the work', async () => {
    const { handler, passages } = setup({ where: 'remote' });
    await handler.run(job({ recordingId: 'r1' }));
    expect(await all(passages)).not.toHaveLength(0); // searchable under 'snowflake-arctic-embed:xs'
  });

  it('still indexes a handout whose PDF cannot be read', async () => {
    const { handler, passages, log } = setup({
      pdf: async (id) => {
        if (id === 'pdf-h') throw new Error('broken PDF');
        return '';
      },
    });
    await handler.run(job({ campaignId: 'c1' }));
    expect((await all(passages)).some((p) => p.ref === 'h-one')).toBe(true);
    expect(log.join(' ')).toMatch(/PDF/);
  });

  it('waits while anyone is in voice when indexing locally, then carries on', async () => {
    const { handler, passages, sources, embedded } = setup();
    sources.voice = 2;
    await handler.run(job({ recordingId: 'r1' }));
    expect(sources.voice).toBe(0); // it slept until the game ended
    expect(embedded.length).toBeGreaterThan(0);
    expect(await all(passages)).not.toHaveLength(0);
  });

  it('does not wait for voice when a remote does the work', async () => {
    const { handler, sources } = setup({ where: 'remote' });
    sources.voice = 2;
    await handler.run(job({ recordingId: 'r1' }));
    expect(sources.voice).toBe(2); // never slept
  });

  it('indexes the words and no vectors when Recall is off, and never asks an embedder', async () => {
    const settings = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.recall.enabled', 'false');
    const { handler, passages, embedded, sources } = setup({ settings });
    await handler.run(job({ campaignId: 'c1' }));
    expect(embedded).toEqual([]);
    const found = await passages.hybrid('c1', 'Osric', null, 'snowflake-arctic-embed:xs', {});
    const got = await passages.get(found.text);
    expect(new Set(got.map((p) => p.source))).toEqual(
      new Set(['transcript', 'notes', 'dm-summary', 'dm-notes']),
    );
    expect((await passages.missingEmbeddings('c1', 100)).length).toBeGreaterThan(0);
    // Nothing was embedded, so switching Recall on later re-embeds the campaign.
    expect(sources.states.get('c1')).toEqual({ model: '', dimensions: 256 });
  });

  it('indexes the tales for members and ties chat to its session', async () => {
    const { handler, passages } = setup();
    await handler.run(job({ campaignId: 'c1' }));
    const got = await all(passages);
    const tale = got.filter((p) => p.source === 'tale');
    expect(tale).toHaveLength(1);
    expect(tale[0]).toMatchObject({
      audience: 'members',
      visibility: 'table',
      recordingId: 'r1',
      ref: 'session:',
    });
    const chat = got.filter((p) => p.source === 'chat');
    expect(chat[0]).toMatchObject({ recordingId: 'r1', atMs: 40_000, audience: 'dm' });
    // The one passage that is not the DM's alone: the tale, and the handout shared with the party.
    expect(new Set(got.filter((p) => p.audience === 'members').map((p) => p.source))).toEqual(
      new Set(['tale', 'handout']),
    );
  });

  it('an upgrade job writes the tales and chat only, then marks the campaign', async () => {
    const { handler, passages, sources } = setup();
    sources.legacy.add('c1');
    await handler.run(job({ kind: INDEX_TALES_JOB, campaignId: 'c1' }));
    expect(new Set((await all(passages)).map((p) => p.source))).toEqual(new Set(['tale', 'chat']));
    expect(await sources.campaignsToUpgrade()).toEqual([]);
  });
});

describe('scheduleRecallIndexing', () => {
  it('queues a whole-campaign job for each campaign never indexed or indexed with another model', async () => {
    const { MemoryJobQueue } = await import('../../../src/lib/jobs/queue.js');
    const { scheduleRecallIndexing } = await import('../../../src/lib/recall/indexJob.js');
    const sources = new MemoryRecallSources();
    const empty = {
      dmNotes: '',
      dmNoteFileIds: [],
      handouts: [],
      chat: [],
      recordingIds: [],
      terms: [],
    };
    for (const c of ['c-new', 'c-old', 'c-done']) sources.campaigns.set(c, empty);
    sources.states.set('c-old', { model: 'some-older-model', dimensions: 256 });
    sources.states.set('c-done', { model: 'snowflake-arctic-embed:xs', dimensions: 256 });
    const queue = new MemoryJobQueue();
    const n = await scheduleRecallIndexing({
      sources,
      queue,
      settings: DEFAULT_AI_SETTINGS,
      now: 5,
    });
    expect(n).toBe(2);
    const jobs = await queue.list();
    expect(jobs.map((j) => [j.kind, j.campaignId]).sort()).toEqual([
      [INDEX_PASSAGES_JOB, 'c-new'],
      [INDEX_PASSAGES_JOB, 'c-old'],
    ]);
  });

  it('still queues the words index when Recall is off, but only for what was never indexed', async () => {
    const { MemoryJobQueue } = await import('../../../src/lib/jobs/queue.js');
    const { scheduleRecallIndexing } = await import('../../../src/lib/recall/indexJob.js');
    const sources = new MemoryRecallSources();
    const empty = {
      dmNotes: '',
      dmNoteFileIds: [],
      handouts: [],
      chat: [],
      recordingIds: [],
      terms: [],
    };
    sources.campaigns.set('c-new', empty);
    sources.campaigns.set('c-done', empty);
    sources.states.set('c-done', { model: '', dimensions: 256 });
    const settings = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.recall.enabled', 'false');
    const queue = new MemoryJobQueue();
    expect(await scheduleRecallIndexing({ sources, queue, settings, now: 5 })).toBe(1);
    expect((await queue.list()).map((j) => j.campaignId)).toEqual(['c-new']);
  });

  it('queues an upgrade job for a campaign indexed before the new layout, once', async () => {
    const { MemoryJobQueue } = await import('../../../src/lib/jobs/queue.js');
    const { scheduleRecallIndexing } = await import('../../../src/lib/recall/indexJob.js');
    const sources = new MemoryRecallSources();
    const empty = {
      dmNotes: '',
      dmNoteFileIds: [],
      handouts: [],
      chat: [],
      recordingIds: [],
      terms: [],
    };
    sources.campaigns.set('c-old', empty);
    sources.states.set('c-old', { model: 'snowflake-arctic-embed:xs', dimensions: 256 });
    sources.legacy.add('c-old');
    const queue = new MemoryJobQueue();
    await scheduleRecallIndexing({ sources, queue, settings: DEFAULT_AI_SETTINGS, now: 5 });
    expect((await queue.list()).map((j) => [j.kind, j.campaignId])).toEqual([
      [INDEX_TALES_JOB, 'c-old'],
    ]);
  });
});

describe('the index jobs never hold the worker while people play (final review)', () => {
  it('hands a local job back for later, instead of waiting, while anyone is in voice', async () => {
    const passages = new MemoryPassageStore();
    const sources = new MemoryRecallSources();
    sources.voice = 2;
    sources.recordings.set('r1', {
      campaignId: 'c1',
      recordingId: 'r1',
      number: 1,
      lines: [{ trackId: 't', speaker: 'A', startMs: 0, text: 'Osric, he said.' }],
      notes: null,
      dmSummary: null,
      tales: [],
    });
    const { e, embedded } = fakeEmbedder('local');
    const deferred: { job: Job; runAfter: number }[] = [];
    const handler = createIndexPassagesHandler({
      passages,
      sources,
      embedder: async () => e,
      settings: async () => DEFAULT_AI_SETTINGS,
      pdfText: async () => '',
      now: () => 1000,
      sleep: async () => {
        throw new Error('must not sleep while holding the worker');
      },
      defer: async (job, runAfter) => void deferred.push({ job, runAfter }),
    });
    await handler.run(job({ recordingId: 'r1' }));
    expect(embedded).toEqual([]);
    expect(deferred).toEqual([
      { job: expect.objectContaining({ recordingId: 'r1' }), runAfter: 1000 + 300_000 },
    ]);
  });

  it('a files job redoes DM Notes and handouts only, never the sessions', async () => {
    const { INDEX_FILES_JOB } = await import('../../../src/lib/recall/indexJob.js');
    const { handler, passages } = setup();
    await handler.run(job({ kind: INDEX_FILES_JOB, campaignId: 'c1' }));
    const sources = new Set((await all(passages)).map((p) => p.source));
    expect(sources).toEqual(new Set(['dm-notes', 'handout']));
  });
});

describe('Lore Import sources', () => {
  const files = async (t: ReturnType<typeof setup>) => {
    const { INDEX_FILES_JOB } = await import('../../../src/lib/recall/indexJob.js');
    await t.handler.run(job({ kind: INDEX_FILES_JOB, campaignId: 'c1' }));
    return (await all(t.passages)).filter((p) => p.source === 'lore');
  };

  it('are the DM’s alone to find, and feed no tale', async () => {
    const t = setup();
    t.sources.campaigns.get('c1')!.lore = [
      { id: 's1', title: 'Old notes', text: 'The harbour of Skelling froze in June.' },
    ];
    expect(await files(t)).toEqual([
      expect.objectContaining({
        ref: 's1',
        label: 'Lore · Old notes',
        visibility: 'dm',
        audience: 'dm',
      }),
    ]);
  });

  it('lose their passages with the source', async () => {
    const t = setup();
    t.sources.campaigns.get('c1')!.lore = [{ id: 's1', title: 'Old notes', text: 'Skelling.' }];
    await files(t);
    t.sources.campaigns.get('c1')!.lore = [];
    expect(await files(t)).toEqual([]);
  });
});

describe('memory evidence after indexing', () => {
  it('is refreshed for the campaign once a job has written', async () => {
    const refreshed: string[] = [];
    const t = setup({ evidence: { refresh: async (c) => void refreshed.push(c) } });
    await t.handler.run(job({ campaignId: 'c1' }));
    expect(refreshed).toEqual(['c1']);
  });

  it('never fails the job when it cannot be refreshed, and says so', async () => {
    const t = setup({
      evidence: {
        refresh: async () => {
          throw new Error('db hiccup');
        },
      },
    });
    await expect(t.handler.run(job({ campaignId: 'c1' }))).resolves.toBeUndefined();
    expect(t.log.join('\n')).toContain('memory evidence not refreshed for c1');
  });
});
