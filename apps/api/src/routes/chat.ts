import { Router } from 'express';
import { AskSchema } from '@virallens/shared';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/index.js';
import {
  askQuestionForUser,
  deleteChatSessionForUser,
  getChatMessagesForUser,
  listChatSessionsForUser,
} from '../rag/service.js';

export function createChatRouter(db: AppDatabase, config: AppConfig): Router {
  const router = Router();

  router.get('/sessions', (req, res) => {
    const sessions = listChatSessionsForUser(db, req.user!.id);
    res.json({ sessions });
  });

  router.get('/sessions/:sessionId/messages', (req, res) => {
    const messages = getChatMessagesForUser(db, req.user!.id, req.params.sessionId);
    if (!messages) {
      res.status(404).json({ error: 'Chat session not found' });
      return;
    }
    res.json({ messages });
  });

  router.delete('/sessions/:sessionId', (req, res) => {
    const deleted = deleteChatSessionForUser(db, req.user!.id, req.params.sessionId);
    if (!deleted) {
      res.status(404).json({ error: 'Chat session not found' });
      return;
    }
    res.json({ deleted: true });
  });

  router.post('/ask', async (req, res, next) => {
    const parsed = AskSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid chat request' });
      return;
    }

    try {
      const response = await askQuestionForUser({
        db,
        config,
        userId: req.user!.id,
        question: parsed.data.question,
        sessionId: parsed.data.sessionId,
        documentFamilyIds: parsed.data.documentFamilyIds,
      });
      res.json(response);
    } catch (err) {
      if (err instanceof Error && err.message === 'Chat session not found') {
        res.status(404).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  return router;
}
