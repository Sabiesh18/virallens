import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/index.js';
import { cosineSimilarity, deserializeVector, embedTexts } from './embeddings.js';

export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  familyId: string;
  documentTitle: string;
  filename: string;
  version: number;
  pageNumber: number;
  sectionHeading: string | null;
  isTable: boolean;
  content: string;
  vectorSim: number;
  ftsRank: number | null;
  lexicalCoverage: number;
  combinedScore: number;
}

export interface RetrievalOutput {
  chunks: RetrievedChunk[];
  searchedDocumentCount: number;
  isBroadSummaryQuery: boolean;
  confidence: number;
}

const QUERY_STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'could', 'did', 'do',
  'does', 'for', 'from', 'get', 'give', 'has', 'have', 'how', 'i', 'in', 'is',
  'it', 'its', 'list', 'me', 'my', 'of', 'on', 'or', 'please', 'show', 'tell',
  'that', 'the', 'their', 'them', 'there', 'these', 'they', 'this', 'to', 'us',
  'was', 'we', 'were', 'what', 'when', 'where', 'which', 'who', 'why', 'will',
  'with', 'would', 'you', 'your', 'about', 'according', 'document', 'documents',
  'file', 'files', 'pdf', 'table', 'section',
]);

export function extractQueryKeywords(question: string): string[] {
  const cleaned = question.toLowerCase().replace(/[^a-z0-9.%$-]+/g, ' ').trim();
  if (!cleaned) return [];
  const raw = cleaned.split(/\s+/).filter(Boolean);
  const filtered = raw.filter((t) => !QUERY_STOPWORDS.has(t) && (t.length >= 2 || /\d/.test(t)));
  return [...new Set(filtered.length > 0 ? filtered : raw)];
}

export function isBroadOverviewQuestion(question: string): boolean {
  return /\b(summarize|summary|overview|key points|what is this|what are these|what does .* cover|explain .* document|topics covered|tell me about)\b/i.test(
    question,
  );
}

function buildFtsQuery(keywords: string[]): string {
  const safeTerms = keywords
    .map((k) => k.replace(/["'*():^]/g, '').trim())
    .filter((k) => k.length >= 2 || /\d/.test(k))
    .slice(0, 12);

  if (safeTerms.length === 0) return '';
  return safeTerms.map((t) => `"${t}"`).join(' OR ');
}

function computeLexicalCoverage(content: string, keywords: string[]): number {
  if (keywords.length === 0) return 0;
  const lower = content.toLowerCase();
  let matched = 0;
  for (const kw of keywords) {
    if (lower.includes(kw)) {
      matched++;
    }
  }
  return matched / keywords.length;
}

interface ActiveChunkRow {
  chunk_id: string;
  document_id: string;
  family_id: string;
  document_title: string;
  filename: string;
  version: number;
  page_number: number;
  section_heading: string | null;
  is_table: number;
  content: string;
  embedding: Uint8Array | null;
  embedding_dim: number;
  embedding_model: string;
}

export async function retrieveActiveChunks(params: {
  db: AppDatabase;
  config: AppConfig;
  userId: string;
  question: string;
  documentFamilyIds?: string[];
  topK?: number;
}): Promise<RetrievalOutput> {
  const { db, config, userId, question, documentFamilyIds, topK = 6 } = params;
  const broad = isBroadOverviewQuestion(question);

  // Count active scoped documents strictly owned by userId
  let familyFilterSql = '';
  const scopeArgs: string[] = [userId];
  if (documentFamilyIds && documentFamilyIds.length > 0) {
    const placeholders = documentFamilyIds.map(() => '?').join(',');
    familyFilterSql = ` AND d.family_id IN (${placeholders})`;
    scopeArgs.push(...documentFamilyIds);
  }

  const countRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM documents d
       WHERE d.user_id = ? AND d.is_active = 1${familyFilterSql}`,
    )
    .get(...scopeArgs) as { cnt: number };

  const searchedDocumentCount = countRow?.cnt ?? 0;
  if (searchedDocumentCount === 0) {
    return { chunks: [], searchedDocumentCount: 0, isBroadSummaryQuery: broad, confidence: 0 };
  }

  // Load candidate chunks ONLY from active documents owned by this user
  const rows = db
    .prepare(
      `SELECT
        c.id AS chunk_id,
        c.document_id,
        c.family_id,
        f.display_title AS document_title,
        d.filename,
        d.version,
        c.page_number,
        c.section_heading,
        c.is_table,
        c.content,
        c.embedding,
        c.embedding_dim,
        c.embedding_model
       FROM chunks c
       JOIN documents d ON c.document_id = d.id
       JOIN document_families f ON c.family_id = f.id
       WHERE c.user_id = ? AND d.user_id = ? AND d.is_active = 1${
         documentFamilyIds && documentFamilyIds.length > 0
           ? ` AND c.family_id IN (${documentFamilyIds.map(() => '?').join(',')})`
           : ''
       }
       ORDER BY c.chunk_index ASC`,
    )
    .all(userId, ...scopeArgs) as unknown as ActiveChunkRow[];

  if (rows.length === 0) {
    return { chunks: [], searchedDocumentCount, isBroadSummaryQuery: broad, confidence: 0 };
  }

  // For broad summary questions, prioritize the earliest representative chunks across active docs
  if (broad) {
    const perDocCap = Math.max(1, Math.ceil(topK / searchedDocumentCount));
    const perDocCounts = new Map<string, number>();
    const picked: RetrievedChunk[] = [];
    for (const r of rows) {
      const cnt = perDocCounts.get(r.document_id) ?? 0;
      if (cnt >= perDocCap) continue;
      perDocCounts.set(r.document_id, cnt + 1);
      picked.push({
        chunkId: r.chunk_id,
        documentId: r.document_id,
        familyId: r.family_id,
        documentTitle: r.document_title,
        filename: r.filename,
        version: r.version,
        pageNumber: r.page_number,
        sectionHeading: r.section_heading,
        isTable: r.is_table === 1,
        content: r.content,
        vectorSim: 0.75,
        ftsRank: null,
        lexicalCoverage: 0.5,
        combinedScore: 0.75,
      });
      if (picked.length >= topK) break;
    }
    return { chunks: picked, searchedDocumentCount, isBroadSummaryQuery: true, confidence: 0.85 };
  }

  const keywords = extractQueryKeywords(question);
  const ftsQuery = buildFtsQuery(keywords);

  // 1. FTS5 BM25 lexical search (strictly filtered on user_id + active document IDs)
  const ftsRankMap = new Map<string, number>();
  if (ftsQuery) {
    const activeDocIds = [...new Set(rows.map((r) => r.document_id))];
    const docPlaceholders = activeDocIds.map(() => '?').join(',');
    try {
      const ftsRows = db
        .prepare(
          `SELECT chunk_id, bm25(chunks_fts) AS bm25_score
           FROM chunks_fts
           WHERE chunks_fts MATCH ?
             AND user_id = ?
             AND document_id IN (${docPlaceholders})
           ORDER BY bm25_score ASC
           LIMIT 40`,
        )
        .all(ftsQuery, userId, ...activeDocIds) as { chunk_id: string; bm25_score: number }[];

      ftsRows.forEach((fr, idx) => {
        ftsRankMap.set(fr.chunk_id, idx + 1);
      });
    } catch {
      // If FTS5 match fails on unusual tokens, degrade cleanly to vector + lexical overlap
    }
  }

  // 2. Dense vector similarity
  const queryEmbed = await embedTexts([question], config);
  const queryVec = queryEmbed.vectors[0] ?? new Float32Array(0);

  const vectorScored = rows.map((row) => {
    let vectorSim = 0;
    if (
      row.embedding &&
      queryVec.length > 0 &&
      row.embedding_dim === queryVec.length &&
      row.embedding_model === queryEmbed.model
    ) {
      const docVec = deserializeVector(row.embedding);
      vectorSim = Math.max(0, cosineSimilarity(queryVec, docVec));
    }
    const searchable = row.section_heading ? `${row.section_heading}\n${row.content}` : row.content;
    const lexicalCoverage = computeLexicalCoverage(searchable, keywords);
    return { row, vectorSim, lexicalCoverage };
  });

  // Sort by vectorSim descending to assign dense ranks
  const byVector = [...vectorScored].sort((a, b) => b.vectorSim - a.vectorSim);
  const vecRankMap = new Map<string, number>();
  byVector.forEach((item, idx) => {
    if (item.vectorSim > 0.05) {
      vecRankMap.set(item.row.chunk_id, idx + 1);
    }
  });

  // 3. Reciprocal Rank Fusion + lexical coverage + table exactness bonus
  const K_RRF = 30;
  const fused: RetrievedChunk[] = vectorScored.map(({ row, vectorSim, lexicalCoverage }) => {
    const vecRank = vecRankMap.get(row.chunk_id) ?? null;
    const ftsRank = ftsRankMap.get(row.chunk_id) ?? null;

    const rrfVec = vecRank ? 1 / (K_RRF + vecRank) : 0;
    const rrfFts = ftsRank ? 1 / (K_RRF + ftsRank) : 0;
    const maxRrf = 2 / (K_RRF + 1);
    const normalizedRrf = (rrfVec + rrfFts) / maxRrf;

    const combinedScore = Number(
      (0.45 * normalizedRrf + 0.35 * lexicalCoverage + 0.2 * vectorSim).toFixed(4),
    );

    return {
      chunkId: row.chunk_id,
      documentId: row.document_id,
      familyId: row.family_id,
      documentTitle: row.document_title,
      filename: row.filename,
      version: row.version,
      pageNumber: row.page_number,
      sectionHeading: row.section_heading,
      isTable: row.is_table === 1,
      content: row.content,
      vectorSim,
      ftsRank,
      lexicalCoverage,
      combinedScore,
    };
  });

  fused.sort((a, b) => b.combinedScore - a.combinedScore);
  const topChunks = fused.slice(0, topK).filter((c) => c.combinedScore > 0.08);
  const top = topChunks[0];
  const confidence = top ? Math.min(1, top.combinedScore) : 0;

  return {
    chunks: topChunks,
    searchedDocumentCount,
    isBroadSummaryQuery: false,
    confidence,
  };
}
