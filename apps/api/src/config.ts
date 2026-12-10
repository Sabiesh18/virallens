import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';

// Load root .env if present (never commit .env to git)
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config();

export type RagProvider = 'openai' | 'gemini' | 'openai_compatible' | 'local';

export interface AppConfig {
  apiPort: number;
  dataDir: string;
  dbPath: string;
  uploadsDir: string;
  authSecret: string;
  cookieSecure: boolean;
  ragProvider: RagProvider;
  geminiApiKey: string;
  geminiChatModel: string;
  geminiEmbedModel: string;
  openaiApiKey: string;
  openaiChatModel: string;
  openaiEmbedModel: string;
  llmBaseUrl: string;
  llmApiKey: string;
  llmChatModel: string;
  llmEmbedModel: string;
  maxUploadBytes: number;
}

function resolveRagProvider(): RagProvider {
  const explicit = (process.env.RAG_PROVIDER || 'auto').toLowerCase();
  if (explicit === 'local') return 'local';
  if (explicit === 'openai' && process.env.OPENAI_API_KEY) return 'openai';
  if (explicit === 'gemini' && process.env.GEMINI_API_KEY) return 'gemini';
  if (explicit === 'openai_compatible' && process.env.LLM_BASE_URL) return 'openai_compatible';

  // Auto-detect based on configured credentials
  if (process.env.GEMINI_API_KEY?.trim()) return 'gemini';
  if (process.env.OPENAI_API_KEY?.trim()) return 'openai';
  if (process.env.LLM_BASE_URL?.trim()) return 'openai_compatible';
  return 'local';
}

// Ephemeral fallback secret for local single-command evaluation if AUTH_SECRET isn't set
const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

export function loadConfig(overrides?: Partial<AppConfig>): AppConfig {
  const dataDir = path.resolve(overrides?.dataDir ?? process.env.DATA_DIR ?? './data');
  const ragProvider = overrides?.ragProvider ?? resolveRagProvider();

  return {
    apiPort: Number(overrides?.apiPort ?? process.env.API_PORT ?? 4000),
    dataDir,
    dbPath: overrides?.dbPath ?? path.join(dataDir, 'virallens.db'),
    uploadsDir: overrides?.uploadsDir ?? path.join(dataDir, 'uploads'),
    authSecret: overrides?.authSecret ?? (process.env.AUTH_SECRET?.trim() || EPHEMERAL_DEV_SECRET),
    cookieSecure: overrides?.cookieSecure ?? process.env.COOKIE_SECURE === 'true',
    ragProvider,
    geminiApiKey: overrides?.geminiApiKey ?? (process.env.GEMINI_API_KEY?.trim() || ''),
    geminiChatModel: overrides?.geminiChatModel ?? (process.env.GEMINI_CHAT_MODEL?.trim() || 'gemini-2.5-flash'),
    geminiEmbedModel: overrides?.geminiEmbedModel ?? (process.env.GEMINI_EMBED_MODEL?.trim() || 'text-embedding-004'),
    openaiApiKey: overrides?.openaiApiKey ?? (process.env.OPENAI_API_KEY?.trim() || ''),
    openaiChatModel: overrides?.openaiChatModel ?? (process.env.OPENAI_CHAT_MODEL?.trim() || 'gpt-4o-mini'),
    openaiEmbedModel: overrides?.openaiEmbedModel ?? (process.env.OPENAI_EMBED_MODEL?.trim() || 'text-embedding-3-small'),
    llmBaseUrl: overrides?.llmBaseUrl ?? (process.env.LLM_BASE_URL?.trim() || ''),
    llmApiKey: overrides?.llmApiKey ?? (process.env.LLM_API_KEY?.trim() || ''),
    llmChatModel: overrides?.llmChatModel ?? (process.env.LLM_CHAT_MODEL?.trim() || 'llama3.2'),
    llmEmbedModel: overrides?.llmEmbedModel ?? (process.env.LLM_EMBED_MODEL?.trim() || 'nomic-embed-text'),
    maxUploadBytes: overrides?.maxUploadBytes ?? 25 * 1024 * 1024, // 25 MB
  };
}
