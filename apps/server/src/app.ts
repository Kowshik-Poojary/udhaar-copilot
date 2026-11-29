import express from 'express';
import cookieParser from 'cookie-parser';
import type { Deps } from './deps';
import { attachActor, requireRole } from './auth';
import { errorHandler } from './http';
import { authRoutes } from './routes/auth';
import { productRoutes } from './routes/products';

export function createApp(deps: Deps) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(attachActor);

  app.get('/api/health', (_req, res) => { res.json({ ok: true }); });
  app.use('/api/auth', authRoutes(deps));
  app.use('/api/products', requireRole('merchant'), productRoutes(deps));

  app.use('/api', (_req, res) => { res.status(404).json({ error: 'Not found' }); });
  app.use(errorHandler);
  return app;
}
