import type { RequestHandler } from 'express';

import type { AuthContext } from '../http/middleware.js';
import { EMPTY_OUTCOMES, featureOf, foundNothing } from './features.js';
import type { UsageCounter } from './usageCounter.js';

/**
 * Counts a use of each listed feature once the server has answered it with success. It reads the account from the
 * request's own authentication after the fact, so it adds no work before the route and none that waits on the counter.
 */
export function usageMiddleware(counter: UsageCounter): RequestHandler {
  return (req, res, next) => {
    let answer: unknown;
    const json = res.json.bind(res);
    // Only to tell an empty search from a full one; the answer is passed on untouched.
    res.json = (body: unknown) => {
      answer = body;
      return json(body);
    };
    res.on('finish', () => {
      if (res.statusCode >= 400) return;
      const hit = featureOf(req.method, req.originalUrl, req.body);
      if (hit === null) return;
      const auth = res.locals.auth as AuthContext | undefined;
      const who = { campaignId: hit.campaignId, userId: auth?.user.id ?? null };
      void counter.hit(hit.feature, who);
      const empty = EMPTY_OUTCOMES[hit.feature];
      if (empty !== undefined && foundNothing(hit.feature, answer)) void counter.hit(empty, who);
    });
    next();
  };
}
