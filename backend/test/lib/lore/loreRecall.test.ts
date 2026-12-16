import { describe, expect, it, vi } from 'vitest';

import { LoreService } from '../../../src/lib/lore/loreService.js';
import { MemoryLoreStore } from '../../../src/lib/lore/loreStore.js';

/** Recall hears about a source's words as they change, not at the next whole index. */
function setup() {
  const recall = { lore: vi.fn(async () => undefined) };
  const store = {
    getMembership: async () => ({ role: 'dm' }),
    getCampaign: async () => ({ id: 'c1' }),
  };
  const table = { campaignHandoutBytes: async () => 0 };
  const service = new LoreService({
    store: store as never,
    table: table as never,
    lore: new MemoryLoreStore(),
    maxFileBytes: 1000,
    recall,
  });
  return { recall, service, user: { id: 'dm' } as never };
}

describe('Lore Import and Recall', () => {
  it('indexes a paste', async () => {
    const t = setup();
    const s = await t.service.addPaste(t.user, 'c1', { title: 'Ice', text: 'It froze.' });
    expect(t.recall.lore).toHaveBeenCalledWith('c1', s.id, 'It froze.', 'Ice');
  });

  it('indexes a text file', async () => {
    const t = setup();
    const s = await t.service.addFile(t.user, 'c1', {
      name: 'ice.md',
      bytes: Buffer.from('Froze.'),
    });
    expect(t.recall.lore).toHaveBeenCalledWith('c1', s.id, 'Froze.', 'ice');
  });

  it('replaces the passages of an edited source', async () => {
    const t = setup();
    const s = await t.service.addPaste(t.user, 'c1', { title: 'Ice', text: 'It froze.' });
    await t.service.update(t.user, 'c1', s.id, { text: 'It thawed.' });
    expect(t.recall.lore).toHaveBeenLastCalledWith('c1', s.id, 'It thawed.', 'Ice');
  });

  it('removes the passages of a deleted source', async () => {
    const t = setup();
    const s = await t.service.addPaste(t.user, 'c1', { title: 'Ice', text: 'It froze.' });
    await t.service.remove(t.user, 'c1', s.id);
    expect(t.recall.lore).toHaveBeenLastCalledWith('c1', s.id, '', '');
  });
});
