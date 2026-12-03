import express, { Router } from 'express';

/**
 * The help guides as Markdown and their pictures, served at `/help` for both apps to draw (0.7.2).
 *
 * Plain static serving outside `/api`, like the page routes, so no REST route exists and the wire contract and the protocol
 * number are untouched. Open to anyone: nothing in the guides is secret. Never cached, so a new version shows at once.
 * Which guides a server has is whatever the build put in `dir`; a server without `HELP_DIR` answers 404 and the apps say so.
 */
export function helpFiles(dir: string): Router {
  const router = Router();
  router.use(
    '/help',
    express.static(dir, {
      redirect: false,
      index: false,
      dotfiles: 'ignore',
      setHeaders: (res) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('X-Content-Type-Options', 'nosniff');
      },
    }),
  );
  return router;
}
