import { Router } from 'express';
import { z } from 'zod';

import type { AccountService } from '../auth/accountService.js';
import { DomainError } from '../errors.js';
import type { Audience } from '../table/handoutService.js';
import type { Handout } from '../table/tableStore.js';
import type { WelcomeService, WelcomeState } from '../table/welcomeService.js';
import { handoutView } from './handoutRoutes.js';
import { authOf, requireAuth } from './middleware.js';

export interface WelcomeRouteDeps {
  accounts: AccountService;
  welcome: WelcomeService;
  /** Tell live clients the welcome handout was just made (to every player). */
  onShown?: (campaignId: string, handout: Handout, audience: Audience) => void;
  /** Tell live clients a handout is gone (the one a replacement took the place of). */
  onRemoved?: (campaignId: string, handoutId: string) => void;
}

const noteBody = z.object({ note: z.string().max(10_000) });
const handoutBody = z.object({
  title: z.string().max(200),
  text: z.string().max(20_000),
  replace: z.boolean().optional(),
});

const stateView = (s: WelcomeState) => ({
  note: s.note,
  handout: s.handout ? handoutView(s.handout, undefined, true) : null,
  sentTo: s.sentTo,
  players: s.players,
});

/** Mounted at `/api/campaigns/:campaignId/welcome`: the DM's welcome screen. Every route is the DM's alone. */
export function welcomeRoutes(deps: WelcomeRouteDeps): Router {
  const { welcome } = deps;
  const router = Router({ mergeParams: true });
  router.use(requireAuth(deps.accounts));
  const campaign = (req: { params: object }): string => {
    const id = (req.params as { campaignId?: string }).campaignId;
    if (typeof id !== 'string' || id.length === 0) throw new DomainError('invalid_input');
    return id;
  };

  router.get('/', async (req, res) => {
    res.json(stateView(await welcome.get(authOf(res).user, campaign(req))));
  });

  router.put('/', async (req, res) => {
    const body = noteBody.parse(req.body);
    res.json(stateView(await welcome.saveNote(authOf(res).user, campaign(req), body.note)));
  });

  router.post('/send', async (req, res) => {
    res.json(await welcome.send(authOf(res).user, campaign(req)));
  });

  router.post('/handout', async (req, res) => {
    const body = handoutBody.parse(req.body);
    const id = campaign(req);
    const made = await welcome.createHandout(authOf(res).user, id, {
      title: body.title,
      text: body.text,
      ...(body.replace === undefined ? {} : { replace: body.replace }),
    });
    if (made.replaced) deps.onRemoved?.(id, made.replaced);
    deps.onShown?.(id, made.handout, { everyone: true, userIds: [] });
    res.status(201).json({
      handout: handoutView(made.handout, undefined, true),
      sentTo: made.sentTo,
      players: made.players,
    });
  });

  return router;
}
