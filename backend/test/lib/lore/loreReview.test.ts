import { randomUUID } from 'node:crypto';

import type { LoreItemBody } from '@vtt-chat-app/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LoreReview } from '../../../src/lib/lore/loreReview.js';
import { LoreService } from '../../../src/lib/lore/loreService.js';
import { MemoryLoreStore } from '../../../src/lib/lore/loreStore.js';
import { MemoryMediaStorage } from '../../../src/lib/media/mediaStorage.js';
import { MemoryStore } from '../../../src/lib/store/memoryStore.js';
import { HandoutService } from '../../../src/lib/table/handoutService.js';
import { LootService } from '../../../src/lib/table/lootService.js';
import { GmNotesService } from '../../../src/lib/table/gmNotesService.js';
import { MemoryTableStore } from '../../../src/lib/table/memoryTableStore.js';
import type { User } from '../../../src/types/index.js';

const dm = { id: 'dm' } as User;
const campaignId = 'c1';
const page = '## House rules\nno elves\n\n## Places\nold text\n\n## My plans\nkeep me';

let lore: MemoryLoreStore;
let table: MemoryTableStore;
let gm: GmNotesService;
let review: LoreReview;
let sourceId: string;
let handouts: HandoutService;
let loot: LootService;
let mediaStore: MemoryMediaStorage;

beforeEach(async () => {
  const store = new MemoryStore();
  vi.spyOn(store, 'getMembership').mockResolvedValue({ role: 'dm' } as never);
  lore = new MemoryLoreStore();
  table = new MemoryTableStore();
  const media = new MemoryMediaStorage();
  gm = new GmNotesService({ store, table, media, maxFileBytes: 1000 });
  handouts = new HandoutService({ store, table, media });
  loot = new LootService({ store, table });
  review = new LoreReview({ lore, gm, handouts, loot, media });
  mediaStore = media;
  const service = new LoreService({ store, table, lore, media, maxFileBytes: 1000 });
  sourceId = (await service.addPaste(dm, campaignId, { title: 'Scribbles', text: 'x' })).id;
  await gm.save(dm, campaignId, page);
});

async function card(body: LoreItemBody, sources = [sourceId]): Promise<string> {
  const id = randomUUID();
  await lore.insertItems([
    { id, campaignId, body, sourceIds: sources, fingerprint: id, state: 'waiting', createdAt: 1 },
  ]);
  return id;
}
const places = () =>
  card({
    kind: 'notes',
    section: 'Places',
    before: 'old text',
    after: 'old text\n\nGreywick is cursed.',
    excerpts: ['cursed'],
  });
const memory = (entryId: string | null) =>
  card({
    kind: 'memory',
    entryId,
    name: 'Ma Tide',
    entryKind: 'person',
    aliases: ['the Warden'],
    gist: 'runs the harbour',
    excerpt: '',
  });
const accept = (id: string) => review.answer(dm, campaignId, id, { answer: 'accept' });
const notes = async () => (await gm.get(dm, campaignId)).body;

describe('the Lore Import review', () => {
  it('lists a card with the titles of the sources behind it', async () => {
    const id = await places();
    expect(await review.list(dm, campaignId)).toEqual([
      expect.objectContaining({
        id,
        kind: 'notes',
        outOfDate: false,
        sources: [{ id: sourceId, title: 'Scribbles' }],
      }),
    ]);
  });

  it('does not list a card whose sources have all been deleted', async () => {
    await places();
    await lore.deleteSource(sourceId);
    expect(await review.list(dm, campaignId)).toEqual([]);
  });

  it('writes an accepted section and leaves the rest of the page byte for byte', async () => {
    await accept(await places());
    expect(await notes()).toBe(
      '## House rules\nno elves\n\n## Places\nold text\n\nGreywick is cursed.\n\n## My plans\nkeep me',
    );
  });

  it('will not write over a section the DM has edited since', async () => {
    const id = await places();
    const edited = page.replace('old text', 'my new words');
    await gm.save(dm, campaignId, edited);
    expect((await review.list(dm, campaignId))[0]?.outOfDate).toBe(true);
    await expect(accept(id)).rejects.toMatchObject({ code: 'conflict' });
    expect(await notes()).toBe(edited);
  });

  it('is not put out of date by an edit to a different section', async () => {
    const id = await places();
    await gm.save(dm, campaignId, page.replace('keep me', 'changed'));
    await accept(id);
    expect(await notes()).toContain('Greywick is cursed.');
  });

  it('accepts once when the same card is accepted twice at once', async () => {
    const id = await places();
    const results = await Promise.allSettled([accept(id), accept(id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await notes()).match(/Greywick is cursed/g)).toHaveLength(1);
  });

  it('leaves the card waiting when the write fails', async () => {
    const id = await places();
    vi.spyOn(gm, 'save').mockRejectedValueOnce(new Error('disk full'));
    await expect(accept(id)).rejects.toThrow('disk full');
    expect((await lore.getItem(id))?.state).toBe('waiting');
  });

  it('creates a hidden entry of the DM’s own from a new memory card', async () => {
    await accept(await memory(null));
    expect(await table.listGlossary(campaignId)).toEqual([
      expect.objectContaining({
        term: 'Ma Tide',
        kind: 'person',
        aliases: ['the Warden'],
        gist: 'runs the harbour',
        visibility: 'dm',
        dmOwned: true,
      }),
    ]);
  });

  it('applies the words and the other names to the entry a card is about', async () => {
    const term = await gm.addTerm(dm, campaignId, { term: 'Mother Tidewarden', kind: 'person' });
    await accept(await memory(term.id));
    expect(await table.listGlossary(campaignId)).toEqual([
      expect.objectContaining({
        id: term.id,
        term: 'Mother Tidewarden',
        aliases: ['Ma Tide', 'the Warden'],
        gist: 'runs the harbour',
      }),
    ]);
  });

  it('creates the entry as new when the one it was about has been deleted', async () => {
    await accept(await memory(randomUUID()));
    expect((await table.listGlossary(campaignId)).map((t) => t.term)).toEqual(['Ma Tide']);
  });

  it('skipping changes nothing but the card', async () => {
    const id = await places();
    await review.answer(dm, campaignId, id, { answer: 'skip' });
    expect(await notes()).toBe(page);
    expect((await lore.getItem(id))?.state).toBe('skipped');
  });

  it('does not find another campaign’s card', async () => {
    const id = await places();
    await expect(review.answer(dm, 'c2', id, { answer: 'skip' })).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});

describe('the other kinds of suggestion', () => {
  const contradiction = () =>
    card({
      kind: 'contradiction',
      section: 'Places',
      about: 'who rules',
      options: [
        { text: 'Aldric rules.', sourceId },
        { text: 'Mara rules.', sourceId },
      ],
    });

  it('writes the answer the DM picked under its section', async () => {
    await review.answer(dm, campaignId, await contradiction(), { answer: 'accept', pick: 1 });
    expect(await notes()).toBe(
      '## House rules\nno elves\n\n## Places\nold text\n\nMara rules.\n\n## My plans\nkeep me',
    );
  });

  it.each([7, undefined])('refuses a pick of %s, and the card keeps waiting', async (pick) => {
    const id = await contradiction();
    await expect(
      review.answer(dm, campaignId, id, {
        answer: 'accept',
        ...(pick === undefined ? {} : { pick }),
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' });
    expect((await lore.getItem(id))?.state).toBe('waiting');
  });

  it('writes nothing when a contradiction is skipped', async () => {
    await review.answer(dm, campaignId, await contradiction(), { answer: 'skip' });
    expect(await notes()).toBe(page);
  });

  it('makes a text handout nobody but the DM can see', async () => {
    await accept(
      await card({ kind: 'handout', title: 'A warning', body: 'Run.', pictureSourceId: null }),
    );
    expect(await table.listHandouts(campaignId, { userId: 'dm', isDm: true })).toEqual([
      expect.objectContaining({
        title: 'A warning',
        body: 'Run.',
        visibility: 'dm',
        recipients: [],
      }),
    ]);
  });

  it('makes a picture handout from a copy, which outlives the source', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
    await mediaStore.put('0a0a0a0a-0000-4000-8000-000000000001', png);
    const at = (await lore.getSource(sourceId))!;
    await lore.putSource({ ...at, kind: 'image', mediaId: '0a0a0a0a-0000-4000-8000-000000000001' });
    await accept(
      await card({ kind: 'handout', title: 'map', body: null, pictureSourceId: sourceId }),
    );
    const [made] = await table.listHandouts(campaignId, { userId: 'dm', isDm: true });
    expect(made).toMatchObject({ kind: 'image', visibility: 'dm' });
    expect(made!.mediaIds[0]).not.toBe('0a0a0a0a-0000-4000-8000-000000000001');
    await mediaStore.delete('0a0a0a0a-0000-4000-8000-000000000001');
    expect(await mediaStore.get(made!.mediaIds[0]!)).toEqual(png);
  });

  it('says so when the picture has been deleted since, and keeps the card', async () => {
    const id = await card({
      kind: 'handout',
      title: 'map',
      body: null,
      pictureSourceId: randomUUID(),
    });
    await expect(accept(id)).rejects.toMatchObject({ code: 'conflict' });
    expect((await lore.getItem(id))?.state).toBe('waiting');
  });

  it('puts accepted loot on the DM’s shelf, not dropped', async () => {
    await accept(await card({ kind: 'loot', name: 'Brass lantern', description: '', quantity: 2 }));
    expect(await table.listLoot(campaignId)).toEqual([
      expect.objectContaining({ name: 'Brass lantern', quantity: 2, droppedAt: null }),
    ]);
  });
});
