import express, { Router } from 'express';
import { z } from 'zod';

import type { AccountService } from '../auth/accountService.js';
import { DomainError } from '../errors.js';
import type { LoreService } from '../lore/loreService.js';
import { checkFirst } from './checkFirst.js';
import { authOf, requireAuth } from './middleware.js';

/**
 * Lore import (0.8.0, protocol 6 row 5), mounted at `/api/campaigns/:campaignId/lore`. DM only (the service checks).
 * Text comes as JSON; a narration comes as its raw bytes with `?title=`, as every other upload here does.
 */
export interface LoreRouteDeps {
  accounts: AccountService;
  lore: LoreService;
  /** So the raw-body reader refuses more before it is buffered. */
  maxAudioBytes: number;
}

const textBody = z.object({
  text: z.string().max(1_000_000),
  title: z.string().max(400).optional(),
});
const audioQuery = z.object({ title: z.string().max(400).optional() });
const applyBody = z.object({
  keep: z.array(z.string().max(64)).max(1000),
  tableKnows: z.array(z.string().max(64)).max(1000),
});

function param(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) throw new DomainError('invalid_input');
  return value;
}

export function loreRoutes(deps: LoreRouteDeps): Router {
  const { lore } = deps;
  const router = Router({ mergeParams: true });
  router.use(requireAuth(deps.accounts));
  const campaign = (req: { params: object }) =>
    param((req.params as { campaignId?: string }).campaignId);
  const raw = express.raw({
    type: (req) => !req.headers['content-type']?.includes('json'),
    limit: deps.maxAudioBytes + 1024,
  });

  router.get('/', async (req, res) => {
    res.json({ imports: await lore.list(authOf(res).user, campaign(req)) });
  });

  // Lore is the DM's alone: asked before an audio body of up to the audio limit is read.
  const dmFirst = checkFirst((req, res) => lore.requireDm(authOf(res).user, campaign(req)));

  router.post('/', dmFirst, raw, async (req, res) => {
    const user = authOf(res).user;
    if (Buffer.isBuffer(req.body)) {
      const { title } = audioQuery.parse(req.query);
      res.status(201).json(await lore.createAudio(user, campaign(req), req.body, title));
      return;
    }
    const body = textBody.safeParse(req.body);
    if (!body.success) throw new DomainError('invalid_input', 'send the lore as text');
    res.status(201).json(await lore.createText(user, campaign(req), body.data));
  });

  router.get('/:importId/proposals', async (req, res) => {
    res.json({
      proposals: await lore.proposals(authOf(res).user, campaign(req), param(req.params.importId)),
    });
  });

  router.post('/:importId/apply', async (req, res) => {
    const body = applyBody.parse(req.body);
    await lore.apply(
      authOf(res).user,
      campaign(req),
      param(req.params.importId),
      body.keep,
      body.tableKnows,
    );
    res.status(204).end();
  });

  router.delete('/:importId', async (req, res) => {
    await lore.remove(authOf(res).user, campaign(req), param(req.params.importId));
    res.status(204).end();
  });

  return router;
}
