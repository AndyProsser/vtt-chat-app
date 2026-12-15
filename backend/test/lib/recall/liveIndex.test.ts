import { MemoryPassageStore, type Embedder } from '@vtt-chat-app/ai';
import { DEFAULT_AI_SETTINGS, setAiSetting, type AiSettings } from '@vtt-chat-app/shared';
import { describe, expect, it } from 'vitest';

import { LiveIndex } from '../../../src/lib/recall/liveIndex.js';

const unit = (seed: number): number[] => {
  const v = Array.from({ length: 256 }, (_, i) => Math.sin(seed + i));
  const len = Math.hypot(...v);
  return v.map((x) => x / len);
};

function setup(
  opts: {
    settings?: AiSettings;
    failEmbed?: boolean;
    recordingAt?: (c: string, at: number) => Promise<{ id: string; startedAt: number } | undefined>;
  } = {},
) {
  const passages = new MemoryPassageStore();
  const termVectors = new Map<string, number[]>();
  const queued: string[] = [];
  const embedder: Embedder = {
    model: 'snowflake-arctic-embed:xs',
    where: 'local',
    embedDocuments: async (texts) => {
      if (opts.failEmbed) throw new Error('ollama is restarting');
      return texts.map((t) => unit(t.length));
    },
    embedQuery: async (t) => unit(t.length),
  };
  const live = new LiveIndex({
    passages,
    terms: {
      setTermEmbeddings: async (rows) => rows.forEach((r) => termVectors.set(r.id, r.embedding)),
    },
    embedder,
    settings: async () => opts.settings ?? DEFAULT_AI_SETTINGS,
    enqueueCampaign: async (id) => void queued.push(id),
    ...(opts.recordingAt ? { recordingAt: opts.recordingAt } : {}),
  });
  const everything = async () => {
    const ids = await passages.hybrid('c1', 'x', unit(1), 'snowflake-arctic-embed:xs', {}, 1000);
    const missing = await passages.missingEmbeddings('c1', 1000);
    return passages.get([...ids.vector, ...missing.map((m) => m.id)]);
  };
  return { live, passages, termVectors, queued, everything };
}

const line = (over: Partial<Parameters<LiveIndex['chat']>[0]> = {}) => ({
  id: 'm1',
  campaignId: 'c1',
  senderName: 'Pat',
  recipientId: null,
  text: 'Osric sold us a map',
  at: 60_000,
  kind: 'chat' as const,
  ...over,
});

const handout = (over = {}) => ({
  id: 'h1',
  campaignId: 'c1',
  title: 'The Skelling map',
  body: 'Drawn on sailcloth.',
  tags: ['map'],
  visibility: 'all' as const,
  mediaIds: [] as string[],
  hasPdf: false,
  ...over,
});

describe('LiveIndex', () => {
  it('applies writes to one scope in the order they were made, however long each embed takes (security review)', async () => {
    const passages = new MemoryPassageStore();
    let call = 0;
    const slowFirst: Embedder = {
      model: 'snowflake-arctic-embed:xs',
      where: 'local',
      // The first write (shared with the party) embeds slowly; the second (hidden from them) quickly.
      embedDocuments: async (texts) => {
        const mine = ++call;
        await new Promise((r) => setTimeout(r, mine === 1 ? 30 : 0));
        return texts.map((t) => unit(t.length));
      },
      embedQuery: async (t) => unit(t.length),
    };
    const live = new LiveIndex({
      passages,
      terms: { setTermEmbeddings: async () => undefined },
      embedder: slowFirst,
      settings: async () => DEFAULT_AI_SETTINGS,
      enqueueCampaign: async () => undefined,
    });
    const shared = live.handout(handout({ visibility: 'all' }));
    const hidden = live.handout(handout({ visibility: 'some' }));
    const deleted = live.handoutDeleted('c1', 'h1');
    await Promise.all([shared, hidden, deleted]);
    const ids = await passages.hybrid('c1', 'x', unit(1), 'snowflake-arctic-embed:xs', {}, 1000);
    expect(ids.vector).toEqual([]); // the delete, made last, wins
  });

  it('makes a table chat line a passage straight away', async () => {
    const { live, everything } = setup();
    await live.chat(line());
    const [p] = await everything();
    expect(p).toMatchObject({
      source: 'chat',
      ref: 'm1',
      visibility: 'table',
      text: 'Pat: Osric sold us a map',
    });
  });

  it('never indexes a whisper or a server notice', async () => {
    const { live, everything } = setup();
    await live.chat(line({ recipientId: 'dm' }));
    await live.chat(line({ id: 'n1', kind: 'notice', senderName: '' }));
    expect(await everything()).toEqual([]);
  });

  it('shows an NPC line under the NPC’s name', async () => {
    const { live, everything } = setup();
    await live.chat(line({ speaker: 'Mother Tidewarden', text: 'The bell rings.' }));
    expect((await everything())[0]!.text).toBe('Mother Tidewarden: The bell rings.');
  });

  it('replaces the DM Notes passages on each save, as DM-only', async () => {
    const { live, everything } = setup();
    await live.dmNotes('c1', '## NPCs\n\nOsric sells maps.', false);
    await live.dmNotes('c1', '## Places\n\nGreywick Light.', false);
    const got = await everything();
    expect(got.map((p) => [p.source, p.visibility, p.text])).toEqual([
      ['dm-notes', 'dm', 'Greywick Light.'],
    ]);
  });

  it('queues the campaign when notes have PDFs, so their text comes back', async () => {
    const { live, queued } = setup();
    await live.dmNotes('c1', 'body', true);
    expect(queued).toEqual(['c1']);
  });

  it('indexes a handout by who it was shared with, and flips it when un-shared', async () => {
    const { live, everything } = setup();
    await live.handout(handout());
    expect((await everything()).every((p) => p.visibility === 'table')).toBe(true);
    await live.handout(handout({ visibility: 'some' }));
    const got = await everything();
    expect(got.length).toBeGreaterThan(0);
    expect(got.every((p) => p.visibility === 'dm')).toBe(true);
  });

  it('removes a deleted handout', async () => {
    const { live, everything } = setup();
    await live.handout(handout());
    await live.handoutDeleted('c1', 'h1');
    expect(await everything()).toEqual([]);
  });

  it('keeps a passage without an embedding when the model is down, and does not throw', async () => {
    const { live, passages } = setup({ failEmbed: true });
    await expect(live.chat(line())).resolves.toBeUndefined();
    expect(await passages.missingEmbeddings('c1', 10)).toHaveLength(1);
  });

  it('re-embeds a glossary entry when it changes', async () => {
    const { live, termVectors } = setup();
    await live.term({
      id: 't1',
      campaignId: 'c1',
      term: 'Osric',
      aliases: ['the ringer'],
      gist: 'ghost',
    });
    expect(termVectors.get('t1')).toHaveLength(256);
  });

  it('writes the words and no vectors when Recall is off (History search still finds them)', async () => {
    const settings = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.recall.enabled', 'false');
    const { live, everything, termVectors, passages } = setup({ settings });
    await live.chat(line());
    await live.term({ id: 't1', campaignId: 'c1', term: 'Osric', aliases: [], gist: '' });
    const got = await everything();
    expect(got.map((p) => p.source)).toEqual(['chat']);
    expect(await passages.missingEmbeddings('c1', 10)).toHaveLength(1); // no vector
    expect(termVectors.size).toBe(0);
  });

  it('ties a chat line sent during a recording to that session', async () => {
    const { live, everything } = setup({
      recordingAt: async (_c, at) => (at >= 50_000 ? { id: 'r1', startedAt: 20_000 } : undefined),
    });
    await live.chat(line({ id: 'in', at: 60_000 }));
    await live.chat(line({ id: 'out', at: 10_000 }));
    const got = await everything();
    expect(got.find((p) => p.ref === 'in')).toMatchObject({ recordingId: 'r1', atMs: 40_000 });
    expect(got.find((p) => p.ref === 'out')).toMatchObject({ recordingId: null, atMs: null });
  });
});
