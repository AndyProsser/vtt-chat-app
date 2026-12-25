import { LORE_PASTE_MAX } from '@vtt-chat-app/shared';
import express, { Router, type RequestHandler } from 'express';
import { z } from 'zod';

import type { AccountService } from '../auth/accountService.js';
import { DomainError } from '../errors.js';
import type { LoreReview } from '../lore/loreReview.js';
import type { LoreService } from '../lore/loreService.js';
import { checkFirst } from './checkFirst.js';
import { authOf, requireAuth } from './middleware.js';

export interface LoreRouteDeps {
  accounts: AccountService;
  lore: LoreService;
  review: LoreReview;
  /** The largest file, so the raw-body reader refuses more before it is buffered. */
  maxFileBytes: number;
}

/** A full paste at four bytes a character (or six, escaped), plus the envelope. */
const JSON_LIMIT = LORE_PASTE_MAX * 6 + 1024;

const pasteBody = z.object({ title: z.string().max(1000).optional(), text: z.string() });
const patchBody = z.object({ title: z.string().max(1000).optional(), text: z.string().optional() });
const answerBody = z.union([
  z.object({ answer: z.literal('accept'), pick: z.number().int().min(0).max(100).optional() }),
  z.object({ answer: z.literal('skip') }),
]);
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

  router.post('/sources/:sourceId/read', async (req, res) => {
    const source = await lore.readAgain(
      authOf(res).user,
      campaign(req),
      param(req.params.sourceId),
    );
    res.status(202).json({ source });
  });

  router.get('/archive', async (req, res) => {
    res.json(await lore.archive(authOf(res).user, campaign(req)));
  });

  router.delete('/builds/:buildId', async (req, res) => {
    await lore.deleteBuild(authOf(res).user, campaign(req), param(req.params.buildId));
    res.status(204).end();
  });

  router.post('/sources/:sourceId/restore', async (req, res) => {
    const source = await lore.restore(authOf(res).user, campaign(req), param(req.params.sourceId));
    res.json({ source });
  });

  router.post('/sources/:sourceId/to-notes', async (req, res) => {
    const file = await lore.moveToNotes(
      authOf(res).user,
      campaign(req),
      param(req.params.sourceId),
    );
    res.status(201).json({ file });
  });

  router.post('/build', async (req, res) => {
    res.status(202).json({ build: await lore.startBuild(authOf(res).user, campaign(req)) });
  });

  router.get('/links', async (req, res) => {
    res.json({ run: await lore.linkRun(authOf(res).user, campaign(req)) });
  });

  router.post('/links', async (req, res) => {
    res.status(202).json({ run: await lore.startLinks(authOf(res).user, campaign(req)) });
  });

  router.get('/review', async (req, res) => {
    res.json({ items: await deps.review.list(authOf(res).user, campaign(req)) });
  });

  router.post('/review/:itemId', json, async (req, res) => {
    const body = answerBody.safeParse(req.body);
    if (!body.success) throw new DomainError('invalid_input', 'say accept or skip');
    const answer =
      body.data.answer === 'skip'
        ? body.data
        : {
            answer: body.data.answer,
            ...(body.data.pick === undefined ? {} : { pick: body.data.pick }),
          };
    await deps.review.answer(authOf(res).user, campaign(req), param(req.params.itemId), answer);
    res.status(204).end();
  });

  return router;
}
