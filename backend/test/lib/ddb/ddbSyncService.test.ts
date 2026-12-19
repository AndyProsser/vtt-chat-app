import { randomBytes } from 'node:crypto';

import sharp from 'sharp';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { MemoryPortraitStore } from '@vtt-chat-app/ai';
import type { FetchOutcome } from '@vtt-chat-app/ddb';

import { CampaignService } from '../../../src/lib/campaigns/campaignService.js';
import { MemoryStore } from '../../../src/lib/store/memoryStore.js';
import { AccountService } from '../../../src/lib/auth/accountService.js';
import { DdbSyncService } from '../../../src/lib/ddb/ddbSyncService.js';
import { readOpenRecordings, startSheetReadings } from '../../../src/lib/ddb/readOpenRecordings.js';
import type { MediaStorage } from '../../../src/lib/media/mediaStorage.js';

let PNG: Buffer;
/** What D&D Beyond really serves: the original upload, here a noisy picture well over the avatar size limit. */
let BIG_PNG: Buffer;
beforeAll(async () => {
  PNG = await sharp({
    create: { width: 600, height: 400, channels: 3, background: '#a33' },
  })
    .png()
    .toBuffer();
  const noise = randomBytes(900 * 900 * 3);
  BIG_PNG = await sharp(noise, { raw: { width: 900, height: 900, channels: 3 } })
    .png()
    .toBuffer();
});

async function setup(
  opts: {
    enabled?: boolean;
    image?: () => Promise<Buffer | undefined>;
    enqueuePortraitRead?: (campaignId: string) => Promise<void>;
  } = {},
) {
  const portraits = new MemoryPortraitStore();
  const store = new MemoryStore();
  const accounts = new AccountService({ store });
  const campaigns = new CampaignService({ store });
  const user = await accounts.register({
    email: 'a@example.com',
    displayName: 'Andy',
    password: 'correct horse battery',
    acceptedConsentVersion: '1',
  });
  const campaign = await campaigns.createCampaign(user, 'Test');
  const character = await campaigns.addCharacter(user, campaign.id, {
    name: 'Old Name',
    className: null,
    race: null,
    level: null,
    avatarUrl: null,
  });
  const stored = new Map<string, Buffer>();
  const media: MediaStorage = {
    put: async (id, b) => void stored.set(id, b),
    get: async (id) => stored.get(id),
    delete: async (id) => void stored.delete(id),
  };
  let sheet: FetchOutcome = {
    ok: true,
    character: {
      name: 'Thessaly',
      race: 'Half-Elf',
      className: 'Fighter',
      level: 5,
      portraitUrl: 'https://www.dndbeyond.com/a.png',
      sheet: null,
      story: NO_STORY,
      state: null,
    },
  };
  let clock = 1_000;
  /** Sheets by character id, for tests with more than one; an Error is thrown. */
  const byId = new Map<string, FetchOutcome | Error>();
  const changed: string[] = [];
  const hooks: { onFetch?: () => Promise<void> } = {};
  const queued: string[] = [];
  const service = new DdbSyncService({
    stories: portraits,
    enqueuePortraitRead:
      opts.enqueuePortraitRead ?? (async (campaignId) => void queued.push(campaignId)),
    store,
    campaigns,
    media,
    enabled: opts.enabled ?? true,
    intervalMs: 1_000,
    now: () => clock,
    onChanged: (id) => changed.push(id),
    fetchSheet: async (id) => {
      await hooks.onFetch?.();
      const found = byId.get(id) ?? sheet;
      if (found instanceof Error) throw found;
      return found;
    },
    fetchImage: opts.image ?? (async () => PNG),
  });
  return {
    store,
    service,
    user,
    campaign,
    character,
    stored,
    changed,
    byId,
    portraits,
    queued,
    set onFetch(run: () => Promise<void>) {
      hooks.onFetch = run;
    },
    setSheet: (s: FetchOutcome) => (sheet = s),
    tick: (ms: number) => (clock += ms),
  };
}

const NO_STORY = {
  backstory: '',
  allies: '',
  organisations: '',
  enemies: '',
  otherNotes: '',
  personality: '',
  ideals: '',
  bonds: '',
  flaws: '',
  appearance: '',
  background: '',
};

const URL1 = 'https://www.dndbeyond.com/characters/123';

const SHEET = {
  abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 },
  maxHp: 50,
  armorClass: 16,
  passivePerception: 11,
  senses: [{ kind: 'darkvision' as const, range: 60 }],
  classes: [{ name: 'Fighter', level: 5, subclass: 'Champion' }],
};

describe('DdbSyncService', () => {
  it('keeps the at-a-glance numbers, and the last good ones when a later read has none', async () => {
    const t = await setup();
    t.setSheet({
      ok: true,
      character: {
        name: 'T',
        race: null,
        className: null,
        level: 5,
        portraitUrl: null,
        sheet: SHEET,
        story: NO_STORY,
      },
    });
    const linked = await t.service.link(t.user, t.campaign.id, t.character.id, URL1);
    expect(linked.sheet).toEqual(SHEET);
    t.setSheet({
      ok: true,
      character: {
        name: 'T',
        race: null,
        className: null,
        level: 5,
        portraitUrl: null,
        sheet: null,
        story: NO_STORY,
      },
    });
    t.tick(5_000);
    const again = await t.service.syncNow(t.user, t.campaign.id, t.character.id);
    expect(again.sheet).toEqual(SHEET);
    expect((await t.store.getCharacter(t.character.id))?.sheet).toEqual(SHEET);
  });

  it('links a character, copying its details and portrait', async () => {
    const t = await setup();
    const c = await t.service.link(t.user, t.campaign.id, t.character.id, URL1);
    expect(c).toMatchObject({
      name: 'Thessaly',
      race: 'Half-Elf',
      className: 'Fighter',
      level: 5,
      sourceUrl: URL1,
      syncedAt: 1_000,
    });
    expect(c.avatarUrl).toMatch(/^avatar:/);
    expect(t.stored.size).toBe(1);
    expect(t.changed).toEqual([t.campaign.id]);
  });

  it('refuses when disabled, for a bad link, and for a private sheet', async () => {
    const off = await setup({ enabled: false });
    await expect(
      off.service.link(off.user, off.campaign.id, off.character.id, URL1),
    ).rejects.toThrow(/not enabled/);
    const t = await setup();
    await expect(
      t.service.link(t.user, t.campaign.id, t.character.id, 'https://evil.example/characters/1'),
    ).rejects.toThrow(/not a D&D Beyond/);
    t.setSheet({ ok: false, reason: 'private' });
    await expect(t.service.link(t.user, t.campaign.id, t.character.id, URL1)).rejects.toThrow(
      /private/,
    );
  });

  it('only lets the owner link their own character', async () => {
    const t = await setup();
    const accounts = new AccountService({ store: t.store });
    const other = await accounts.register({
      email: 'b@example.com',
      displayName: 'B',
      password: 'correct horse battery',
      acceptedConsentVersion: '1',
    });
    await expect(t.service.link(other, t.campaign.id, t.character.id, URL1)).rejects.toThrow();
  });

  it("syncs progress, and re-imports the portrait only when the sheet's own changes", async () => {
    const t = await setup();
    await t.service.link(t.user, t.campaign.id, t.character.id, URL1);
    const mine = await t.store.getCharacter(t.character.id);
    await t.store.putCharacter({ ...mine!, avatarUrl: 'emblem:dragon' });
    t.setSheet({
      ok: true,
      character: {
        name: 'Thessaly',
        race: 'Half-Elf',
        className: 'Fighter',
        level: 6,
        portraitUrl: 'https://www.dndbeyond.com/a.png',
        sheet: null,
        story: NO_STORY,
      },
    });
    const after = await t.service.syncNow(t.user, t.campaign.id, t.character.id);
    expect(after.level).toBe(6);
    expect(after.avatarUrl).toBe('emblem:dragon');
    t.setSheet({
      ok: true,
      character: {
        name: 'Thessaly',
        race: null,
        className: null,
        level: 6,
        portraitUrl: 'https://www.dndbeyond.com/b.png',
        sheet: null,
        story: NO_STORY,
      },
    });
    const next = await t.service.syncNow(t.user, t.campaign.id, t.character.id);
    expect(next.avatarUrl).toMatch(/^avatar:/);
    expect(next.race).toBe('Half-Elf'); // missing in the reply: keep what we had
  });

  it('shrinks a portrait that is far over the size limit to a small square', async () => {
    const t = await setup({ image: async () => BIG_PNG });
    expect(BIG_PNG.length).toBeGreaterThan(256 * 1024);
    const c = await t.service.link(t.user, t.campaign.id, t.character.id, URL1);
    expect(c.avatarUrl).toMatch(/^avatar:/);
    const [bytes] = [...t.stored.values()];
    const meta = await sharp(bytes).metadata();
    expect([meta.width, meta.height]).toEqual([256, 256]);
    expect(bytes!.length).toBeLessThanOrEqual(256 * 1024);
  });

  it('tries the portrait again on the next sync when the first import failed', async () => {
    let fail = true;
    const t = await setup({ image: async () => (fail ? undefined : PNG) });
    const c = await t.service.link(t.user, t.campaign.id, t.character.id, URL1);
    expect(c.avatarUrl).toBeNull();
    expect(c.sourceAvatar).toBeNull();
    fail = false;
    const next = await t.service.syncNow(t.user, t.campaign.id, t.character.id);
    expect(next.avatarUrl).toMatch(/^avatar:/);
  });

  it('keeps the last good data and syncedAt when D&D Beyond fails', async () => {
    const t = await setup();
    await t.service.link(t.user, t.campaign.id, t.character.id, URL1);
    t.setSheet({ ok: false, reason: 'unavailable' });
    await expect(t.service.syncNow(t.user, t.campaign.id, t.character.id)).rejects.toThrow(
      /could not be reached/,
    );
    const c = await t.store.getCharacter(t.character.id);
    expect(c).toMatchObject({ name: 'Thessaly', syncedAt: 1_000 });
  });

  it('the timer refreshes only stale linked characters', async () => {
    const t = await setup();
    await t.service.link(t.user, t.campaign.id, t.character.id, URL1);
    expect(await t.service.syncDue()).toBe(0);
    t.tick(5_000);
    expect(await t.service.syncDue()).toBe(1);
    expect((await t.store.getCharacter(t.character.id))?.syncedAt).toBe(6_000);
  });

  it('does not store a picture that is not an image or is too large', async () => {
    const t = await setup();
    const svc = new DdbSyncService({
      store: t.store,
      campaigns: new CampaignService({ store: t.store }),
      media: {
        put: async () => undefined,
        get: async () => undefined,
        delete: async () => undefined,
      },
      enabled: true,
      intervalMs: 1,
      fetchSheet: async () => ({
        ok: true,
        character: {
          name: 'X',
          race: null,
          className: null,
          level: null,
          portraitUrl: 'https://www.dndbeyond.com/x.svg',
          sheet: null,
          story: NO_STORY,
        },
      }),
      fetchImage: async () => Buffer.from('<svg onload=alert(1)>'),
    });
    const c = await svc.link(t.user, t.campaign.id, t.character.id, URL1);
    expect(c.avatarUrl).toBeNull();
  });

  it('unlinking clears the link but keeps the character as it is', async () => {
    const t = await setup();
    await t.service.link(t.user, t.campaign.id, t.character.id, URL1);
    const c = await t.service.unlink(t.user, t.campaign.id, t.character.id);
    expect(c).toMatchObject({ sourceUrl: null, syncedAt: null, name: 'Thessaly' });
  });

  it('makes a linked character in one step, and leaves nothing behind when the sheet cannot be read (protocol 4)', async () => {
    const t = await setup();
    t.setSheet({ ok: false, reason: 'private' });
    await expect(t.service.createLinked(t.user, t.campaign.id, URL1)).rejects.toThrow(/private/);
    expect(await t.store.listCharacters(t.user.id, t.campaign.id)).toHaveLength(1); // only the one setup made

    t.setSheet({
      ok: true,
      character: {
        name: 'Thessaly',
        race: 'Half-Elf',
        className: 'Fighter',
        level: 5,
        portraitUrl: null,
        sheet: SHEET,
        story: NO_STORY,
      },
    });
    const made = await t.service.createLinked(t.user, t.campaign.id, URL1);
    expect(made).toMatchObject({
      name: 'Thessaly',
      race: 'Half-Elf',
      className: 'Fighter',
      level: 5,
      sourceUrl: URL1,
      syncedAt: 1_000,
      sheet: SHEET,
    });
    expect(await t.store.listCharacters(t.user.id, t.campaign.id)).toHaveLength(2);
    await expect(
      t.service.createLinked(t.user, t.campaign.id, 'https://example.com/x'),
    ).rejects.toThrow(/not a D&D Beyond/);
  });
});

describe('DdbSyncService.snapshot', () => {
  const state = {
    level: 5,
    hp: { current: 4, max: 48, temp: 0 },
    conditions: ['poisoned'],
    deathSaves: { successes: 0, failures: 0, stable: false },
    limited: [],
    slots: [],
    hitDiceUsed: 0,
    inspiration: false,
    appearance: {},
  };
  const read = (over: { state: typeof state | null } = { state }): FetchOutcome => ({
    ok: true,
    character: {
      name: 'Thrain',
      race: null,
      className: null,
      level: 5,
      portraitUrl: null,
      sheet: null,
      story: NO_STORY,
      ...over,
    },
  });

  /** A player whose active character is linked to D&D Beyond character `sheetId`. */
  async function player(t: Awaited<ReturnType<typeof setup>>, sheetId: number) {
    const userId = `player-${sheetId}`;
    const id = `character-${sheetId}`;
    await t.store.putCharacter({
      ...t.character,
      id,
      userId,
      sourceUrl: `https://www.dndbeyond.com/characters/${sheetId}`,
    });
    await t.store.putMembership({
      campaignId: t.campaign.id,
      userId,
      role: 'player',
      activeCharacterId: id,
      suspendedCharacterId: null,
      joinedAt: 1,
    });
    return id;
  }

  const kept = (t: Awaited<ReturnType<typeof setup>>) =>
    [...t.store.characterSnapshots.values()].map((s) => [s.characterId, s.phase, s.state.hp]);

  it('snapshots each player\u2019s active linked character', async () => {
    const t = await setup();
    t.setSheet(read());
    const a = await player(t, 1);
    const b = await player(t, 2);
    expect(await t.service.snapshot(t.campaign.id, 'rec', 'start')).toBe(2);
    expect(kept(t)).toEqual([
      [a, 'start', state.hp],
      [b, 'start', state.hp],
    ]);
    // and the roster gets what the same reading said
    expect((await t.store.getCharacter(a))?.name).toBe('Thrain');
  });

  it('stores nothing when sync is off, the sheet is private or there is no state', async () => {
    const off = await setup({ enabled: false });
    off.setSheet(read());
    await player(off, 1);
    expect(await off.service.snapshot(off.campaign.id, 'rec', 'start')).toBe(0);
    for (const sheet of [{ ok: false, reason: 'private' } as const, read({ state: null })]) {
      const t = await setup();
      t.setSheet(sheet);
      await player(t, 1);
      expect(await t.service.snapshot(t.campaign.id, 'rec', 'end')).toBe(0);
      expect(kept(t)).toEqual([]);
    }
  });

  it('one failing sheet does not stop the others', async () => {
    const t = await setup();
    t.setSheet(read());
    await player(t, 1);
    const b = await player(t, 2);
    t.byId.set('1', new Error('boom'));
    expect(await t.service.snapshot(t.campaign.id, 'rec', 'end')).toBe(1);
    expect(kept(t)).toEqual([[b, 'end', state.hp]]);
  });

  it('keeps every reading taken during a recording, for each one that is open', async () => {
    const t = await setup();
    t.setSheet(read());
    const a = await player(t, 1);
    const open = {
      open: () => [[t.campaign.id, {}]] as never,
      current: () => ({ recordingId: 'rec', status: 'IN-PROGRESS' as const, startedAt: 0 }),
    };
    await readOpenRecordings(open, t.service);
    t.tick(1_000);
    await readOpenRecordings(open, t.service);
    expect(kept(t)).toEqual([
      [a, 'during', state.hp],
      [a, 'during', state.hp],
    ]);
  });

  it('does not undo an unlink made while the sheet was being read', async () => {
    const t = await setup();
    t.setSheet(read());
    const a = await player(t, 1);
    t.onFetch = async () => {
      const now = (await t.store.getCharacter(a))!;
      await t.store.putCharacter({ ...now, sourceUrl: null });
    };
    await t.service.snapshot(t.campaign.id, 'rec', 'start');
    expect((await t.store.getCharacter(a))?.sourceUrl).toBeNull();
    expect((await t.store.getCharacter(a))?.name).not.toBe('Thrain');
  });
});

describe('DdbSyncService and the portrait', () => {
  it('a first link queues a read', async () => {
    const t = await setup();
    await t.service.link(t.user, t.campaign.id, t.character.id, URL1);
    expect(t.queued).toEqual([t.campaign.id]);
    expect((await t.portraits.getStory(t.character.id))?.story).toEqual(NO_STORY);
  });

  it('an unchanged story queues nothing', async () => {
    const t = await setup();
    await t.service.link(t.user, t.campaign.id, t.character.id, URL1);
    await t.service.syncNow(t.user, t.campaign.id, t.character.id);
    expect(t.queued).toHaveLength(1);
  });

  it('a story still unread is queued again', async () => {
    const t = await setup();
    t.portraits.characters.push({
      id: t.character.id,
      campaignId: t.campaign.id,
      userId: t.user.id,
      name: 'Thessaly',
      race: null,
      className: null,
    });
    await t.service.link(t.user, t.campaign.id, t.character.id, URL1);
    await t.service.syncNow(t.user, t.campaign.id, t.character.id);
    expect(t.queued).toHaveLength(2);
    const story = (await t.portraits.getStory(t.character.id))!;
    await t.portraits.markRead(t.character.id, story.hash, [], false);
    await t.service.syncNow(t.user, t.campaign.id, t.character.id);
    expect(t.queued).toHaveLength(2);
  });

  it('a failing queue does not fail the sync', async () => {
    const t = await setup({
      enqueuePortraitRead: async () => {
        throw new Error('database gone');
      },
    });
    await expect(
      t.service.link(t.user, t.campaign.id, t.character.id, URL1),
    ).resolves.toMatchObject({ name: 'Thessaly' });
  });
});

describe('startSheetReadings', () => {
  const recordings = {
    open: () => [['camp', {}]] as never,
    current: () => ({ recordingId: 'rec', status: 'IN-PROGRESS' as const, startedAt: 0 }),
  };
  const fiveMinutes = 5 * 60_000;

  it('reads once every five minutes, and never while the last pass is still going', async () => {
    vi.useFakeTimers();
    let calls = 0;
    let finish = () => {};
    const snapshot = () => {
      calls += 1;
      return new Promise<number>((resolve) => (finish = () => resolve(1)));
    };
    const timer = startSheetReadings(recordings, { snapshot }, () => {});
    try {
      await vi.advanceTimersByTimeAsync(fiveMinutes - 1);
      expect(calls).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(calls).toBe(1);
      await vi.advanceTimersByTimeAsync(fiveMinutes);
      expect(calls).toBe(1);
      finish();
      await vi.advanceTimersByTimeAsync(fiveMinutes);
      expect(calls).toBe(2);
    } finally {
      clearInterval(timer);
      vi.useRealTimers();
    }
  });
});
