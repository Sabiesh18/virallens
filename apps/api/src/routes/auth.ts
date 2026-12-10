import crypto from 'node:crypto';
import fs from 'node:fs';
import { Router } from 'express';
import { LoginSchema, RegisterSchema } from '@virallens/shared';
import { hashPassword, signSessionToken, verifyPassword } from '../auth/crypto.js';
import { createAuthMiddleware, SESSION_COOKIE_NAME } from '../auth/middleware.js';
import type { AppConfig } from '../config.js';
import { type AppDatabase, withTransaction } from '../db/index.js';

export function createAuthRouter(db: AppDatabase, config: AppConfig): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db, config.authSecret);

  const setSessionCookie = (res: import('express').Response, token: string) => {
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.cookieSecure,
      path: '/',
      maxAge: 1000 * 60 * 60 * 24 * 7,
    });
  };

  router.post('/register', (req, res) => {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data' });
      return;
    }

    const { name, email, password } = parsed.data;
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: string } | undefined;
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }

    const id = crypto.randomUUID();
    const passwordHash = hashPassword(password);
    const createdAt = new Date().toISOString();

    db.prepare('INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)').run(
      id,
      name,
      email,
      passwordHash,
      createdAt,
    );

    const token = signSessionToken({ id, email, name }, config.authSecret);
    setSessionCookie(res, token);

    res.status(201).json({
      user: { id, name, email, createdAt },
      token,
    });
  });

  router.post('/login', (req, res) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login credentials' });
      return;
    }

    const { email, password } = parsed.data;
    const row = db
      .prepare('SELECT id, name, email, password_hash, created_at FROM users WHERE email = ?')
      .get(email) as
      | { id: string; name: string; email: string; password_hash: string; created_at: string }
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const token = signSessionToken({ id: row.id, email: row.email, name: row.name }, config.authSecret);
    setSessionCookie(res, token);

    res.json({
      user: { id: row.id, name: row.name, email: row.email, createdAt: row.created_at },
      token,
    });
  });

  router.post('/logout', (_req, res) => {
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, (req, res) => {
    const row = db
      .prepare('SELECT id, name, email, created_at FROM users WHERE id = ?')
      .get(req.user!.id) as { id: string; name: string; email: string; created_at: string } | undefined;

    if (!row) {
      res.status(401).json({ error: 'User not found' });
      return;
    }

    res.json({
      user: { id: row.id, name: row.name, email: row.email, createdAt: row.created_at },
    });
  });

  // Full hard account deletion (documents, chunks, FTS, files, chats, user)
  router.delete('/account', requireAuth, (req, res) => {
    const userId = req.user!.id;
    const docs = db
      .prepare('SELECT storage_path FROM documents WHERE user_id = ?')
      .all(userId) as { storage_path: string }[];

    withTransaction(db, () => {
      db.prepare('DELETE FROM chunks_fts WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    });

    for (const d of docs) {
      fs.rmSync(d.storage_path, { force: true });
    }
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    res.json({ deleted: true });
  });

  return router;
}
