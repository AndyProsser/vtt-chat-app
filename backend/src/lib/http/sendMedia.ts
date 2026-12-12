import { pipeline } from 'node:stream/promises';
import type { Response } from 'express';
import type { MediaBody } from '../media/mediaStorage.js';

/**
 * Streams a stored file as the response body, so a 100 MB file never sits whole in the server's memory (24/7 review,
 * 2026-12-12). The caller sets the type and safety headers first. Once bytes are on their way no error page can follow,
 * so a failure part-way (the viewer went away, the file vanished) just closes the connection.
 */
export async function sendMedia(res: Response, body: MediaBody): Promise<void> {
  res.setHeader('Content-Length', String(body.size));
  try {
    await pipeline(body.stream(), res);
  } catch {
    res.destroy();
  }
}
