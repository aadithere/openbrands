import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { ZodError } from 'zod';
import { api } from './routes.js';
import { HttpError } from './lib/errors.js';
import { env } from './env.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });
  app.use(
    cors({
      origin: [env.publicOrigin, 'http://localhost:5173', 'http://127.0.0.1:5173'],
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '2mb' }));

  app.use('/api', api);

  // Desktop builds point this at the bundled UI instead of the working directory.
  const distDir = process.env.OPENBRANDS_WEB_DIR ?? path.join(process.cwd(), 'dist');
  if (fs.existsSync(path.join(distDir, 'index.html'))) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
  }

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found', code: 'not_found' });
  });

  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (error instanceof ZodError) {
      res.status(400).json({ error: 'Invalid request', code: 'validation_error', issues: error.flatten() });
      return;
    }
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: error.message, code: error.code, details: error.details });
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    console.error('[api] unhandled error:', message);
    res.status(500).json({ error: 'An internal error occurred. Check the server log.', code: 'internal_error' });
  });

  return app;
}
