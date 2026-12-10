import type { EngineInfoDTO } from '@virallens/shared';
import type { AppConfig } from '../config.js';

export interface EmbeddingResult {
  vectors: Float32Array[];
  dim: number;
  model: string;
}

const LOCAL_DIM = 384;
const LOCAL_MODEL_ID = 'local-subword-hash-v1';

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'has', 'he',
  'in', 'is', 'it', 'its', 'of', 'on', 'or', 'that', 'the', 'to', 'was', 'were',
  'will', 'with', 'this', 'these', 'those', 'their', 'they', 'we', 'our', 'you',
  'your', 'can', 'could', 'should', 'would', 'may', 'might', 'what', 'which',
  'who', 'whom', 'when', 'where', 'why', 'how', 'does', 'do', 'did', 'into',
]);

function fnv1a32(str: string, seed = 2166136261): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function embedLocalText(text: string): Float32Array {
  const vec = new Float32Array(LOCAL_DIM);
  const normalized = text.toLowerCase().replace(/[^a-z0-9.%$-]+/g, ' ').trim();
  if (!normalized) return vec;

  const tokens = normalized.split(/\s+/).filter((t) => t.length > 0);
  const contentTokens = tokens.filter((t) => !STOPWORDS.has(t));
  const active = contentTokens.length > 0 ? contentTokens : tokens;

  const addFeature = (feature: string, weight: number) => {
    const idx = fnv1a32(feature, 2166136261) % LOCAL_DIM;
    const sign = (fnv1a32(feature, 0x9e3779b9) & 1) === 0 ? 1 : -1;
    vec[idx] = (vec[idx] ?? 0) + sign * weight;
  };

  for (let i = 0; i < active.length; i++) {
    const tok = active[i]!;
    // Unigram token (higher weight for numbers/codes and longer domain terms)
    const isCodeOrNumber = /\d/.test(tok);
    const w = isCodeOrNumber ? 2.2 : Math.min(2.0, 0.9 + tok.length * 0.08);
    addFeature(`w:${tok}`, w);

    // Character 3-grams & 4-grams for morphological similarity
    if (tok.length >= 4 && !isCodeOrNumber) {
      const padded = `_${tok}_`;
      for (let j = 0; j <= padded.length - 3; j++) {
        addFeature(`c3:${padded.slice(j, j + 3)}`, 0.35);
      }
    }

    // Word bigrams for phrase matching
    if (i + 1 < active.length) {
      addFeature(`b:${tok}_${active[i + 1]!}`, 1.25);
    }
  }

  // L2 normalize
  let normSq = 0;
  for (let i = 0; i < LOCAL_DIM; i++) {
    normSq += vec[i]! * vec[i]!;
  }
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < LOCAL_DIM; i++) {
      vec[i] = vec[i]! / norm;
    }
  }
  return vec;
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i]!;
    const vb = b[i]!;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

export function serializeVector(vec: Float32Array): Uint8Array {
  return new Uint8Array(vec.buffer, vec.byteOffset, vec.byteLength);
}

export function deserializeVector(blob: Uint8Array | Buffer): Float32Array {
  const copy = new Uint8Array(blob.byteLength);
  copy.set(blob);
  return new Float32Array(copy.buffer);
}

export function getEngineInfo(config: AppConfig): EngineInfoDTO {
  switch (config.ragProvider) {
    case 'gemini':
      return {
        provider: 'gemini',
        chatModel: config.geminiChatModel,
        embedModel: config.geminiEmbedModel,
        modeLabel: `Gemini (${config.geminiChatModel})`,
      };
    case 'openai':
      return {
        provider: 'openai',
        chatModel: config.openaiChatModel,
        embedModel: config.openaiEmbedModel,
        modeLabel: `OpenAI (${config.openaiChatModel})`,
      };
    case 'openai_compatible':
      return {
        provider: 'openai_compatible',
        chatModel: config.llmChatModel,
        embedModel: config.llmEmbedModel,
        modeLabel: `Custom LLM (${config.llmChatModel})`,
      };
    default:
      return {
        provider: 'local',
        chatModel: 'local-grounded-extractive-v1',
        embedModel: LOCAL_MODEL_ID,
        modeLabel: 'Local Grounded (Zero-Key)',
      };
  }
}

async function embedWithOpenAI(
  texts: string[],
  baseUrl: string,
  apiKey: string,
  model: string,
): Promise<EmbeddingResult> {
  const vectors: Float32Array[] = [];
  const batchSize = 32;

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({ model, input: batch }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Embeddings request failed (${res.status}): ${body.slice(0, 300)}`);
    }
    const json = (await res.json()) as { data: { embedding: number[]; index: number }[] };
    const sorted = [...json.data].sort((a, b) => a.index - b.index);
    for (const item of sorted) {
      vectors.push(new Float32Array(item.embedding));
    }
  }

  return {
    vectors,
    dim: vectors[0]?.length ?? 0,
    model,
  };
}

async function embedWithGemini(
  texts: string[],
  apiKey: string,
  model: string,
): Promise<EmbeddingResult> {
  const cleanModel = model.startsWith('models/') ? model : `models/${model}`;
  const vectors: Float32Array[] = [];
  const batchSize = 32;

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const url = `https://generativelanguage.googleapis.com/v1beta/${cleanModel}:batchEmbedContents?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requests: batch.map((text) => ({
          model: cleanModel,
          content: { parts: [{ text }] },
        })),
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Gemini embeddings failed (${res.status}): ${body.slice(0, 300)}`);
    }
    const json = (await res.json()) as { embeddings: { values: number[] }[] };
    for (const item of json.embeddings) {
      vectors.push(new Float32Array(item.values));
    }
  }

  return {
    vectors,
    dim: vectors[0]?.length ?? 0,
    model: cleanModel,
  };
}

export async function embedTexts(texts: string[], config: AppConfig): Promise<EmbeddingResult> {
  if (texts.length === 0) {
    return { vectors: [], dim: LOCAL_DIM, model: LOCAL_MODEL_ID };
  }

  if (config.ragProvider === 'gemini' && config.geminiApiKey) {
    return embedWithGemini(texts, config.geminiApiKey, config.geminiEmbedModel);
  }
  if (config.ragProvider === 'openai' && config.openaiApiKey) {
    return embedWithOpenAI(texts, 'https://api.openai.com/v1', config.openaiApiKey, config.openaiEmbedModel);
  }
  if (config.ragProvider === 'openai_compatible' && config.llmBaseUrl) {
    return embedWithOpenAI(texts, config.llmBaseUrl, config.llmApiKey, config.llmEmbedModel);
  }

  return {
    vectors: texts.map(embedLocalText),
    dim: LOCAL_DIM,
    model: LOCAL_MODEL_ID,
  };
}
