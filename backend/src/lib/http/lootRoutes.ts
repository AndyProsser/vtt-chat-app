import { Router } from 'express';
import { z } from 'zod';

import type { AccountService } from '../auth/accountService.js';
import { DomainError } from '../errors.js';
import type { LootService } from '../table/lootService.js';
import type { LootItem } from '../table/tableStore.js';
import { isItemType, isRarity, type ItemType, type Rarity } from '@vtt-chat-app/shared';
import { authOf, requireAuth } from './middleware.js';

export interface LootRouteDeps {
  accounts: AccountService;
  loot: LootService;
  /** Live notification: an item was dropped, claimed or removed. */
  onChange?: (event: 'dropped' | 'claimed' | 'removed', item: LootItem) => void;
  /** The DM posted an item that is still on the table into chat again. */
  onRedrop?: (item: LootItem) => void;
  /** A player's "added to my sheet" flag changed; told only to the people who may see it. */
  onConfirmed?: (
    campaignId: string,
    itemId: string,
    confirmed: boolean,
    userIds: readonly string[],
  ) => void;
}

const dropBody = z.object({
  name: z.string().max(200).optional(),
  description: z.string().max(2000).optional(),
  quantity: z.number().int().min(1).max(100_000).optional(),
  kind: z.enum(['item', 'coin']).optional(),
  itemType: z.string().max(40).optional(),
  rarity: z.string().max(40).nullable().optional(),
  srdId: z.string().max(100).optional(),
  assignTo: z.string().min(1).max(64).optional(),
});
// What the DM may change as a prepared item drops: its words, and who it goes to.
const dropEditsBody = z.object({
  name: z.string().max(200).optional(),
  description: z.string().max(2000).optional(),
  assignTo: z.string().min(1).max(64).optional(),
});
const batchBody = z.object({ items: z.array(dropBody).max(50) });
// A POST (a read-only search) so the tray app's REST relay, which refuses query strings, can reach it.
const catalogQuery = z.object({
  q: z.string().max(100).optional(),
  type: z.string().max(40).optional(),
  rarity: z.string().max(40).optional(),
  magic: z.boolean().optional(),
  limit: z.number().int().min(1).max(200).default(50),
});
const rollBody = z.object({
  cr: z.number().min(0).max(30),
  kind: z.enum(['individual', 'hoard']),
});
const draftBody = z.object({
  name: z.string().min(1).max(200),
  kind: z.enum(['item', 'coin']),
  quantity: z.number().int().min(1).max(100_000),
  description: z.string().max(2000).optional(),
  itemType: z.string().max(40),
  rarity: z.string().max(40).nullable(),
  srdId: z.string().max(100).optional(),
});
const rerollBody = z.object({ cr: z.number().min(0).max(30), draft: draftBody });
const claimBody = z.object({ for: z.enum(['self', 'party']).optional() });
const splitBody = z.object({ userIds: z.array(z.string().max(64)).optional() });

function param(value: string | string[] | undefined): string {
  if (typeof value !== 'string' || value.length === 0) throw new DomainError('invalid_input');
  return value;
}

/** Mounted at `/api/campaigns/:campaignId/loot`. */
export function lootRoutes(deps: LootRouteDeps): Router {
  const { loot } = deps;
  const router = Router({ mergeParams: true });
  router.use(requireAuth(deps.accounts));
  const campaign = (req: { params: object }): string =>
    param((req.params as { campaignId?: string }).campaignId);

  router.get('/', async (req, res) => {
    res.json({ loot: await loot.list(authOf(res).user, campaign(req)) });
  });

  router.post('/catalog', async (req, res) => {
    const q = catalogQuery.parse(req.body ?? {});
    if (q.type !== undefined && !isItemType(q.type))
      throw new DomainError('invalid_input', 'unknown item type');
    if (q.rarity !== undefined && !isRarity(q.rarity))
      throw new DomainError('invalid_input', 'unknown rarity');
    const items = await loot.catalog(authOf(res).user, campaign(req), {
      ...(q.q !== undefined ? { query: q.q } : {}),
      ...(q.type !== undefined ? { type: q.type as ItemType } : {}),
      ...(q.rarity !== undefined ? { rarity: q.rarity as Rarity } : {}),
      ...(q.magic !== undefined ? { magic: q.magic } : {}),
      limit: q.limit,
    });
    res.json({ items });
  });

  router.post('/roll', async (req, res) => {
    const body = rollBody.parse(req.body);
    res.json({ drafts: await loot.roll(authOf(res).user, campaign(req), body) });
  });

  router.post('/roll/reroll', async (req, res) => {
    const body = rerollBody.parse(req.body);
    const draft = await loot.rerollEntry(authOf(res).user, campaign(req), body.cr, {
      ...body.draft,
      itemType: body.draft.itemType as ItemType,
      rarity: body.draft.rarity as Rarity | null,
    });
    res.json({ draft });
  });

  router.post('/batch', async (req, res) => {
    const body = batchBody.parse(req.body);
    const items = await loot.dropMany(authOf(res).user, campaign(req), body.items);
    for (const item of items) {
      deps.onChange?.('dropped', item);
      if (item.claimedBy) deps.onChange?.('claimed', item);
    }
    res.status(201).json({ items });
  });

  router.post('/', async (req, res) => {
    const body = dropBody.parse(req.body);
    const item = await loot.drop(authOf(res).user, campaign(req), body);
    deps.onChange?.('dropped', item);
    if (item.claimedBy) deps.onChange?.('claimed', item);
    res.status(201).json({ item });
  });

  // Premade loot (protocol 7): prepared ahead on the DM's shelf, hidden from every player until it is dropped.
  router.post('/prepared', async (req, res) => {
    const body = dropBody.parse(req.body);
    const item = await loot.prepare(authOf(res).user, campaign(req), body);
    res.status(201).json({ item });
  });

  router.post('/:itemId/drop', async (req, res) => {
    const body = dropEditsBody.parse(req.body ?? {});
    const item = await loot.dropPrepared(
      authOf(res).user,
      campaign(req),
      param(req.params.itemId),
      body,
    );
    deps.onChange?.('dropped', item);
    if (item.claimedBy) deps.onChange?.('claimed', item);
    res.json({ item });
  });

  router.post('/:itemId/claim', async (req, res) => {
    const body = claimBody.parse(req.body ?? {});
    const item = await loot.claim(
      authOf(res).user,
      campaign(req),
      param(req.params.itemId),
      body.for,
    );
    deps.onChange?.('claimed', item);
    res.json({ item: await loot.view(authOf(res).user, campaign(req), item) });
  });

  router.post('/:itemId/redrop', async (req, res) => {
    const item = await loot.redrop(authOf(res).user, campaign(req), param(req.params.itemId));
    deps.onRedrop?.(item);
    res.json({ item: await loot.view(authOf(res).user, campaign(req), item) });
  });

  router.post('/:itemId/confirm', async (req, res) => {
    const body = z.object({ confirmed: z.boolean() }).parse(req.body);
    const user = authOf(res).user;
    const campaignId = campaign(req);
    const item = await loot.confirm(user, campaignId, param(req.params.itemId), body.confirmed);
    deps.onConfirmed?.(
      campaignId,
      item.id,
      body.confirmed,
      await loot.confirmAudience(campaignId, item, user.id),
    );
    res.json({ item: await loot.view(user, campaignId, item) });
  });

  router.post('/:itemId/store', async (req, res) => {
    const item = await loot.stash(authOf(res).user, campaign(req), param(req.params.itemId));
    deps.onChange?.('claimed', item);
    res.json({ item: await loot.view(authOf(res).user, campaign(req), item) });
  });

  // Putting it back reuses the "claimed" notice: the item now has nobody holding it.
  router.post('/:itemId/return', async (req, res) => {
    const item = await loot.giveBack(authOf(res).user, campaign(req), param(req.params.itemId));
    deps.onChange?.('claimed', item);
    res.json({ item: await loot.view(authOf(res).user, campaign(req), item) });
  });

  router.post('/:itemId/assign', async (req, res) => {
    const body = z.object({ userId: z.string().min(1).max(64) }).parse(req.body);
    const item = await loot.assign(
      authOf(res).user,
      campaign(req),
      param(req.params.itemId),
      body.userId,
    );
    deps.onChange?.('claimed', item);
    res.json({ item: await loot.view(authOf(res).user, campaign(req), item) });
  });

  router.post('/:itemId/split', async (req, res) => {
    const body = splitBody.parse(req.body ?? {});
    const item = await loot.split(
      authOf(res).user,
      campaign(req),
      param(req.params.itemId),
      body.userIds,
    );
    deps.onChange?.('claimed', item);
    res.json({ item: await loot.view(authOf(res).user, campaign(req), item) });
  });

  router.delete('/:itemId', async (req, res) => {
    const item = await loot.remove(authOf(res).user, campaign(req), param(req.params.itemId));
    deps.onChange?.('removed', item);
    res.status(204).end();
  });

  return router;
}
