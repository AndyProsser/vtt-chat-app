import { randomUUID } from 'node:crypto';

import type { LoreItemBody } from '@vtt-chat-app/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LoreReview } from '../../../src/lib/lore/loreReview.js';
import { LoreService } from '../../../src/lib/lore/loreService.js';
import { MemoryLoreStore } from '../../../src/lib/lore/loreStore.js';
import { MemoryMediaStorage } from '../../../src/lib/media/mediaStorage.js';
import { MemoryStore } from '../../../src/lib/store/memoryStore.js';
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

beforeEach(async () => {
  const store = new MemoryStore();
  vi.spyOn(store, 'getMembership').mockResolvedValue({ role: 'dm' } as never);
  lore = new MemoryLoreStore();
  table = new MemoryTableStore();
  const media = new MemoryMediaStorage();
  gm = new GmNotesService({ store, table, media, maxFileBytes: 1000 });
  review = new LoreReview({ lore, gm });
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
