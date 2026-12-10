import fs from 'node:fs';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createAuthMiddleware } from './auth/middleware.js';
import { type AppConfig, loadConfig } from './config.js';
import { type AppDatabase, openDatabase } from './db/index.js';
import { getEngineInfo } from './rag/embeddings.js';
import { createAuthRouter } from './routes/auth.js';
import { createChatRouter } from './routes/chat.js';
import { createDocumentsRouter } from './routes/documents.js';

export interface AppInstance {
  app: express.Express;
  db: AppDatabase;
  config: AppConfig;
  close: () => void;
}

export function createApp(overrides?: Partial<AppConfig>): AppInstance {
  const config = loadConfig(overrides);
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.uploadsDir, { recursive: true });

  const db = openDatabase(config.dbPath);
  const app = express();

  app.use(
    cors({
      origin: ['http://localhost:3000', 'http://127.0.0.1:3000'],
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      engine: getEngineInfo(config),
    });
  });

  const requireAuth = createAuthMiddleware(db, config.authSecret);

  app.use('/api/auth', createAuthRouter(db, config));
  app.use('/api/documents', requireAuth, createDocumentsRouter(db, config));
  app.use('/api/chat', requireAuth, createChatRouter(db, config));

  // Global error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    const status =
      typeof err === 'object' && err !== null && 'code' in err && (err as { code?: string }).code === 'LIMIT_FILE_SIZE'
        ? 413
        : 500;
    res.status(status).json({ error: message });
  });

  return {
    app,
    db,
    config,
    close: () => {
      db.close();
    },
  };
}
