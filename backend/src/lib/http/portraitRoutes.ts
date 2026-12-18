import {
  PORTRAIT_LINE_MAX_CHARS,
  PORTRAIT_MAX_LINES,
  visibleLines,
  type PortraitStore,
} from '@vtt-chat-app/ai';
import { Router } from 'express';
import { z } from 'zod';

import type { AccountService } from '../auth/accountService.js';
import { DomainError } from '../errors.js';
import type { Store } from '../store/store.js';
import { authOf, requireAuth } from './middleware.js';

export interface PortraitRouteDeps {
  accounts: AccountService;
  store: Store;
  portraits: PortraitStore;
  now?: () => number;
}

const lineBody = z.object({
  text: z
    .string()
    .transform((s) => s.replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(1).max(PORTRAIT_LINE_MAX_CHARS)),
});

/**
 * A character's portrait, for the player whose character it is and the campaign's DM; to anyone else it does not exist.
 * The hooks are the DM's alone, and the sheet's own writing is never returned at all.
 */
export function portraitRoutes(deps: PortraitRouteDeps): Router {
  const { store, portraits } = deps;
  const now = deps.now ?? Date.now;
  const router = Router({ mergeParams: true });
  router.use(requireAuth(deps.accounts));

  async function open(params: object, userId: string) {
    const { campaignId, characterId } = params as Record<string, string>;
    const m = await store.getMembership(campaignId!, userId);
    if (!m) throw new DomainError('forbidden', 'not a member of this campaign');
    const character = await store.getCharacter(characterId!);
    const isDm = m.role === 'dm';
    if (!character || character.campaignId !== campaignId || (!isDm && character.userId !== userId))
      throw new DomainError('not_found');
    return { characterId: character.id, isDm };
  }

  async function view(characterId: string, isDm: boolean) {
    const lines = visibleLines(await portraits.lines(characterId)).map(
      // Only a sheet line still waiting is unaccepted.
      ({ id, text, source, edited, approved }) => ({
        id,
        text,
        source,
        edited,
        approved: approved || edited || source !== 'sheet',
      }),
    );
    if (!isDm) return { lines };
    return { lines, hooks: (await portraits.getStory(characterId))?.hooks ?? [] };
  }

  /** Only a line the reader can see can be changed: a candidate, or another character's, is not there. */
  async function shownLine(characterId: string, lineId: string) {
    const found = visibleLines(await portraits.lines(characterId)).find((l) => l.id === lineId);
    if (!found) throw new DomainError('not_found');
    return found;
  }

  const textOf = (body: unknown): string => {
    const parsed = lineBody.safeParse(body);
    if (!parsed.success)
      throw new DomainError(
        'invalid_input',
        `a line is 1 to ${PORTRAIT_LINE_MAX_CHARS} characters`,
      );
    return parsed.data.text;
  };

  router.get('/', async (req, res) => {
    const { characterId, isDm } = await open(req.params, authOf(res).user.id);
    res.json(await view(characterId, isDm));
  });

  router.post('/lines', async (req, res) => {
    const { characterId, isDm } = await open(req.params, authOf(res).user.id);
    const text = textOf(req.body);
    const shown = visibleLines(await portraits.lines(characterId));
    // Lines people wrote are never pushed out, so past the limit a new one would not show at all.
    if (shown.filter((l) => l.source === 'hand' || l.edited).length >= PORTRAIT_MAX_LINES)
      throw new DomainError(
        'invalid_input',
        `a portrait holds ${PORTRAIT_MAX_LINES} lines; remove one first`,
      );
    await portraits.addLine({ characterId, text, source: 'hand', at: now() });
    res.json(await view(characterId, isDm));
  });

  router.patch('/lines/:lineId', async (req, res) => {
    const { characterId, isDm } = await open(req.params, authOf(res).user.id);
    const text = textOf(req.body);
    const line = await shownLine(characterId, String(req.params.lineId));
    await portraits.editLine(line.id, text);
    res.json(await view(characterId, isDm));
  });

  router.post('/lines/:lineId/accept', async (req, res) => {
    const { characterId, isDm } = await open(req.params, authOf(res).user.id);
    const line = await shownLine(characterId, String(req.params.lineId));
    await portraits.approveLine(line.id);
    res.json(await view(characterId, isDm));
  });

  router.delete('/lines/:lineId', async (req, res) => {
    const { characterId, isDm } = await open(req.params, authOf(res).user.id);
    const line = await shownLine(characterId, String(req.params.lineId));
    await portraits.removeLine(line.id);
    res.json(await view(characterId, isDm));
  });

  return router;
}

/** Which characters the reader may open a portrait of: all of the campaign's for the DM, their own for a player. */
export function portraitListRoutes(deps: PortraitRouteDeps): Router {
  const router = Router({ mergeParams: true });
  router.use(requireAuth(deps.accounts));
  router.get('/', async (req, res) => {
    const { campaignId } = req.params as Record<string, string>;
    const userId = authOf(res).user.id;
    const m = await deps.store.getMembership(campaignId!, userId);
    if (!m) throw new DomainError('forbidden', 'not a member of this campaign');
    const all = await deps.portraits.campaignCharacters(campaignId!);
    res.json({
      characters: all
        .filter((c) => m.role === 'dm' || c.userId === userId)
        .map(({ id, userId: owner, name }) => ({ id, userId: owner, name })),
    });
  });
  return router;
}
