import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AccountService } from '../../../src/lib/auth/accountService.js';
import { CampaignService } from '../../../src/lib/campaigns/campaignService.js';
import { MemoryMediaStorage } from '../../../src/lib/media/mediaStorage.js';
import { Hub, type Connection } from '../../../src/lib/realtime/hub.js';
import { MemoryReplayBuffer } from '../../../src/lib/realtime/replayBuffer.js';
import type { RecallLive } from '../../../src/lib/recall/liveIndex.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';
import { GmNotesService } from '../../../src/lib/table/gmNotesService.js';
import { HandoutService } from '../../../src/lib/table/handoutService.js';
import { MemoryTableStore } from '../../../src/lib/table/memoryTableStore.js';
import type { User } from '../../../src/types/index.js';

// Recall's live writes are wired to where the campaign's text changes (0.8.0, Task 8).
const backend = await openTestBackend();
afterAll(() => backend.close());

class Conn implements Connection {
  constructor(readonly id: string) {}
  send(): void {}
  close(): void {}
}
const frame = (t: string, d: unknown): string => JSON.stringify({ v: 1, t, d });

let calls: { method: string; arg: Record<string, unknown> }[];
const spy: RecallLive = {
  chat: async (arg) => void calls.push({ method: 'chat', arg }),
  dmNotes: async (campaignId, body, hasPdfs) =>
    void calls.push({ method: 'dmNotes', arg: { campaignId, body, hasPdfs } }),
  handout: async (arg) => void calls.push({ method: 'handout', arg }),
  handoutDeleted: async (campaignId, handoutId) =>
    void calls.push({ method: 'handoutDeleted', arg: { campaignId, handoutId } }),
  term: async (arg) => void calls.push({ method: 'term', arg }),
  lore: async (campaignId, importId, text) =>
    void calls.push({ method: 'lore', arg: { campaignId, importId, text } }),
};
const settle = () => new Promise((r) => setTimeout(r, 0)); // the hooks are fire-and-forget

let hub: Hub;
let dm: User;
let campaignId: string;
let token: string;
let gm: GmNotesService;
let handouts: HandoutService;

beforeEach(async () => {
  calls = [];
  const store = await backend.reset();
  const accounts = new AccountService({ store });
  const campaigns = new CampaignService({ store });
  dm = await accounts.register({
    email: 'dm@example.com',
    displayName: 'Dee',
    password: 'correct horse battery',
    acceptedConsentVersion: '1',
  });
  token = (await accounts.signInWithPassword(dm.email, 'correct horse battery')).sessionToken;
  campaignId = (await campaigns.createCampaign(dm, 'Table')).id;
  hub = new Hub({ store, accounts, replay: new MemoryReplayBuffer(), liveIndex: spy });
  const table = new MemoryTableStore();
  const media = new MemoryMediaStorage();
  gm = new GmNotesService({ store, table, media, maxFileBytes: 1_000_000, liveIndex: spy });
  handouts = new HandoutService({ store, table, media, liveIndex: spy });
});
afterEach(() => hub.close());

describe('Recall live-index wiring', () => {
  it('a table chat line', async () => {
    hub.accept(new Conn('c'));
    await hub.receive('c', frame('auth', { token }));
    await hub.receive('c', frame('resume', { campaignId }));
    await hub.receive('c', frame('chat.message', { campaignId, text: 'Osric sold us a map' }));
    await settle();
    expect(calls).toEqual([
      {
        method: 'chat',
        arg: expect.objectContaining({
          campaignId,
          text: 'Osric sold us a map',
          recipientId: null,
        }),
      },
    ]);
  });

  it('saving DM Notes', async () => {
    await gm.save(dm, campaignId, '## NPCs\n\nOsric.');
    await settle();
    expect(calls).toEqual([
      { method: 'dmNotes', arg: { campaignId, body: '## NPCs\n\nOsric.', hasPdfs: false } },
    ]);
  });

  it('adding and editing a glossary entry', async () => {
    const term = await gm.addTerm(dm, campaignId, { term: 'Osric', kind: 'person', aliases: [] });
    await gm.updateTerm(dm, campaignId, term.id, { term: 'Osric Fennwater' });
    await settle();
    expect(calls.map((c) => [c.method, c.arg.term])).toEqual([
      ['term', 'Osric'],
      ['term', 'Osric Fennwater'],
    ]);
  });

  it('creating, hiding and deleting a handout', async () => {
    const h = await handouts.createText(dm, campaignId, { title: 'The map', body: 'Sailcloth.' });
    await handouts.delete(dm, campaignId, h.id);
    await settle();
    expect(calls.map((c) => c.method)).toEqual(['handout', 'handoutDeleted']);
    expect(calls[0]!.arg).toMatchObject({
      id: h.id,
      title: 'The map',
      visibility: 'dm',
      hasPdf: false,
    });
  });
});
