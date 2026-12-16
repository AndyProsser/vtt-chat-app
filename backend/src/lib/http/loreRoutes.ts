import { LORE_PASTE_MAX } from '@vtt-chat-app/shared';
import express, { Router, type RequestHandler } from 'express';
import { z } from 'zod';

import type { AccountService } from '../auth/accountService.js';
import { DomainError } from '../errors.js';
import type { LoreService } from '../lore/loreService.js';
import { checkFirst } from './checkFirst.js';
import { authOf, requireAuth } from './middleware.js';

export interface LoreRouteDeps {
  accounts: AccountService;
  lore: LoreService;
  /** The largest file, so the raw-body reader refuses more before it is buffered. */
  maxFileBytes: number;
}

/** A full paste at four bytes a character (or six, escaped), plus the envelope. */
const JSON_LIMIT = LORE_PASTE_MAX * 6 + 1024;

const pasteBody = z.object({ title: z.string().max(1000).optional(), text: z.string() });
const patchBody = z.object({ title: z.string().max(1000).optional(), text: z.string().optional() });
const fileQuery = z.object({ name: z.string().max(300) });

function param(value: string | string[] | undefined): string {
  if (typeof value !== 'string' || value.length === 0) throw new DomainError('invalid_input');
  return value;
}

/**
 * Lore Import, mounted at `/api/campaigns/:campaignId/lore` on a server that runs AI. **The DM's alone**: that is
 * checked before any body is read.
 */
export function loreRoutes(deps: LoreRouteDeps): Router {
  const { lore } = deps;
  const router = Router({ mergeParams: true });
  router.use(requireAuth(deps.accounts));
  const campaign = (req: { params: object }): string =>
    param((req.params as { campaignId?: string }).campaignId);
  router.use(checkFirst((req, res) => lore.requireDm(authOf(res).user, campaign(req))));

  router.get('/', async (req, res) => {
    res.json(await lore.overview(authOf(res).user, campaign(req)));
  });

  // One route for both: `?name=` is a file sent raw, without it the body is a paste in JSON.
  const json = express.json({ limit: JSON_LIMIT });
  const raw = express.raw({ type: () => true, limit: deps.maxFileBytes + 1024 });
  const body: RequestHandler = (req, res, next) =>
    req.query.name === undefined ? json(req, res, next) : raw(req, res, next);

  router.post('/sources', body, async (req, res) => {
    const user = authOf(res).user;
    if (req.query.name !== undefined) {
      const query = fileQuery.safeParse(req.query);
      if (!query.success) throw new DomainError('invalid_input', 'bad file name');
      const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const source = await lore.addFile(user, campaign(req), { bytes, name: query.data.name });
      res.status(201).json({ source });
      return;
    }
    const paste = pasteBody.safeParse(req.body);
    if (!paste.success) throw new DomainError('invalid_input', 'there is no text in that');
    res.status(201).json({ source: await lore.addPaste(user, campaign(req), paste.data) });
  });

  router.get('/sources/:sourceId', async (req, res) => {
    res.json(await lore.read(authOf(res).user, campaign(req), param(req.params.sourceId)));
  });

  router.patch('/sources/:sourceId', json, async (req, res) => {
    const patch = patchBody.safeParse(req.body);
    if (!patch.success) throw new DomainError('invalid_input', 'bad source');
    res.json({
      source: await lore.update(
        authOf(res).user,
        campaign(req),
        param(req.params.sourceId),
        patch.data,
      ),
    });
  });

  router.delete('/sources/:sourceId', async (req, res) => {
    await lore.remove(authOf(res).user, campaign(req), param(req.params.sourceId));
    res.status(204).end();
  });

  return router;
}
