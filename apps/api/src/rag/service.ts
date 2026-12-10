import crypto from 'node:crypto';
import type { AskResponseDTO, ChatMessageDTO, ChatSessionDTO, Citation } from '@virallens/shared';
import type { AppConfig } from '../config.js';
import { type AppDatabase, withTransaction } from '../db/index.js';
import { retrieveActiveChunks } from './retriever.js';
import { synthesizeGroundedAnswer } from './synthesizer.js';

interface RawSessionRow {
  id: string;
  user_id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface RawMessageRow {
  id: string;
  session_id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  abstained: number;
  citations_json: string;
  provider_used: string | null;
  created_at: string;
}

function mapMessage(row: RawMessageRow): ChatMessageDTO {
  return {
    id: row.id,
    sessionId: row.session_id,
    role: row.role,
    content: row.content,
    abstained: row.abstained === 1,
    citations: JSON.parse(row.citations_json) as Citation[],
    providerUsed: row.provider_used,
    createdAt: row.created_at,
  };
}

export function listChatSessionsForUser(db: AppDatabase, userId: string): ChatSessionDTO[] {
  const rows = db
    .prepare('SELECT id, title, created_at, updated_at FROM chat_sessions WHERE user_id = ? ORDER BY updated_at DESC')
    .all(userId) as unknown as RawSessionRow[];

  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export function getChatMessagesForUser(
  db: AppDatabase,
  userId: string,
  sessionId: string,
): ChatMessageDTO[] | null {
  const session = db
    .prepare('SELECT id FROM chat_sessions WHERE id = ? AND user_id = ?')
    .get(sessionId, userId) as { id: string } | undefined;
  if (!session) return null;

  const rows = db
    .prepare('SELECT * FROM chat_messages WHERE session_id = ? AND user_id = ? ORDER BY created_at ASC')
    .all(sessionId, userId) as unknown as RawMessageRow[];

  return rows.map(mapMessage);
}

export function deleteChatSessionForUser(
  db: AppDatabase,
  userId: string,
  sessionId: string,
): boolean {
  const res = db
    .prepare('DELETE FROM chat_sessions WHERE id = ? AND user_id = ?')
    .run(sessionId, userId);
  return Number(res.changes) > 0;
}

export async function askQuestionForUser(params: {
  db: AppDatabase;
  config: AppConfig;
  userId: string;
  question: string;
  sessionId?: string;
  documentFamilyIds?: string[];
}): Promise<AskResponseDTO> {
  const { db, config, userId, question, sessionId: requestedSessionId, documentFamilyIds } = params;

  let resolvedSessionId = requestedSessionId;
  let history: { role: 'user' | 'assistant'; content: string }[] = [];

  if (resolvedSessionId) {
    const existing = db
      .prepare('SELECT id FROM chat_sessions WHERE id = ? AND user_id = ?')
      .get(resolvedSessionId, userId) as { id: string } | undefined;
    if (!existing) {
      throw new Error('Chat session not found');
    }
    const prevRows = db
      .prepare(
        'SELECT role, content FROM chat_messages WHERE session_id = ? AND user_id = ? ORDER BY created_at ASC LIMIT 20',
      )
      .all(resolvedSessionId, userId) as { role: 'user' | 'assistant'; content: string }[];
    history = prevRows;
  }

  const retrieval = await retrieveActiveChunks({
    db,
    config,
    userId,
    question,
    documentFamilyIds,
    topK: 6,
  });

  const synthesis = await synthesizeGroundedAnswer({
    question,
    retrieval,
    history,
    config,
  });

  const nowUser = new Date().toISOString();
  const nowAssistant = new Date(Date.now() + 1).toISOString();
  const userMsgId = crypto.randomUUID();
  const assistantMsgId = crypto.randomUUID();

  const finalSessionId = withTransaction(db, () => {
    let sid = resolvedSessionId;
    if (!sid) {
      sid = crypto.randomUUID();
      const title = question.length > 56 ? `${question.slice(0, 53)}...` : question;
      db.prepare(
        'INSERT INTO chat_sessions (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      ).run(sid, userId, title, nowUser, nowAssistant);
    } else {
      db.prepare('UPDATE chat_sessions SET updated_at = ? WHERE id = ? AND user_id = ?').run(
        nowAssistant,
        sid,
        userId,
      );
    }

    db.prepare(
      `INSERT INTO chat_messages (
        id, session_id, user_id, role, content, abstained, citations_json, provider_used, created_at
      ) VALUES (?, ?, ?, 'user', ?, 0, '[]', NULL, ?)`,
    ).run(userMsgId, sid, userId, question, nowUser);

    db.prepare(
      `INSERT INTO chat_messages (
        id, session_id, user_id, role, content, abstained, citations_json, provider_used, created_at
      ) VALUES (?, ?, ?, 'assistant', ?, ?, ?, ?, ?)`,
    ).run(
      assistantMsgId,
      sid,
      userId,
      synthesis.answer,
      synthesis.abstained ? 1 : 0,
      JSON.stringify(synthesis.citations),
      synthesis.providerUsed,
      nowAssistant,
    );

    return sid;
  });

  return {
    sessionId: finalSessionId,
    userMessage: {
      id: userMsgId,
      sessionId: finalSessionId,
      role: 'user',
      content: question,
      abstained: false,
      citations: [],
      providerUsed: null,
      createdAt: nowUser,
    },
    assistantMessage: {
      id: assistantMsgId,
      sessionId: finalSessionId,
      role: 'assistant',
      content: synthesis.answer,
      abstained: synthesis.abstained,
      citations: synthesis.citations,
      providerUsed: synthesis.providerUsed,
      createdAt: nowAssistant,
    },
    searchedDocumentCount: retrieval.searchedDocumentCount,
    retrievalConfidence: retrieval.confidence,
  };
}
