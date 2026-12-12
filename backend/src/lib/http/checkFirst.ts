import type { Request, RequestHandler, Response } from 'express';

/**
 * Runs `check` before the next handler, so an upload route refuses someone who may not upload before it reads a body of
 * up to 100 MB into memory (24/7 review, 2026-12-12). The service checks again; this only saves the wasted read.
 * Express 5 passes a rejected promise on to the error handler.
 */
export function checkFirst(check: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return async (req, res, next) => {
    await check(req, res);
    next();
  };
}
