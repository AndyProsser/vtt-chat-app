import { Router } from 'express';
import { z } from 'zod';

import type { AccountService } from '../auth/accountService.js';
import { DomainError } from '../errors.js';
import type { RecallService } from '../recall/recallService.js';
import { authOf, requireAuth } from './middleware.js';

/** Recall (0.8.0, protocol 6 rows 1–2), mounted at `/api/campaigns/:campaignId/recall`. DM only (the service checks). */
export interface RecallRouteDeps {
  accounts: AccountService;
  recall: RecallService;
}

const searchQuery = z.object({
  q: z.string().max(200).default(''),
  sessions: z
    .string()
    .regex(/^(last3|last10|all|[0-9a-f-]{1,64})$/i)
    .default('all'),
});
const markBody = z.union([
  z.object({ passageId: z.string().min(1).max(64) }).strict(),
  z.object({ entryId: z.string().min(1).max(64) }).strict(),
]);

function param(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) throw new DomainError('invalid_input');
  return value;
}

export function recallRoutes(deps: RecallRouteDeps): Router {
  const router = Router({ mergeParams: true });
  router.use(requireAuth(deps.accounts));
  const campaign = (req: { params: object }) =>
    param((req.params as { campaignId?: string }).campaignId);

  router.get('/', async (req, res) => {
    const { q, sessions } = searchQuery.parse(req.query);
    res.json(await deps.recall.search(authOf(res).user, campaign(req), q, sessions));
  });

  router.get('/passages/:passageId', async (req, res) => {
    res.json(
      await deps.recall.context(authOf(res).user, campaign(req), param(req.params.passageId)),
    );
  });

  router.post('/marks', async (req, res) => {
    await deps.recall.mark(authOf(res).user, campaign(req), markBody.parse(req.body));
    res.status(204).end();
  });

  return router;
}
