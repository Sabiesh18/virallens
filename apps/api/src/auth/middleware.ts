import type { Request, Response, NextFunction } from 'express';
import { verifySessionToken } from './crypto.js';
import type { AppDatabase } from '../db/index.js';

export const SESSION_COOKIE_NAME = 'vl_session';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export function createAuthMiddleware(db: AppDatabase, authSecret: string) {
  return function requireAuth(req: Request, res: Response, next: NextFunction): void {
    const cookieToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
    const token = cookieToken || bearerToken;

    if (!token) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const payload = verifySessionToken(token, authSecret);
    if (!payload) {
      res.status(401).json({ error: 'Invalid or expired session' });
      return;
    }

    // Verify user still exists in DB (in case user deleted their account)
    const row = db
      .prepare('SELECT id, email, name FROM users WHERE id = ?')
      .get(payload.sub) as { id: string; email: string; name: string } | undefined;

    if (!row) {
      res.status(401).json({ error: 'Account no longer exists' });
      return;
    }

    req.user = row;
    next();
  };
}
