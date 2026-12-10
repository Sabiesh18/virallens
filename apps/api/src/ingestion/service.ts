import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Citation, DocumentBrief, DocumentFamilyGroup, DocumentVersionSummary } from '@virallens/shared';
import type { AppConfig } from '../config.js';
import { type AppDatabase, withTransaction } from '../db/index.js';
import { embedTexts, serializeVector } from '../rag/embeddings.js';
import { chunkParsedBlocks } from './chunker.js';
import { buildDocumentBrief } from './docBrief.js';
import { parsePdfBuffer } from './pdfParser.js';
import { parseCsvText, parseDocxBuffer, parsePlainOrMarkdownText } from './textParser.js';
import type { ParsedDocument } from './types.js';

export function normalizeFamilyTitle(filename: string): { normalizedTitle: string; displayTitle: string } {
  const base = path.basename(filename, path.extname(filename));
  // Strip explicit trailing version suffixes such as _v2, -v10, (2), (v3)
  const stripped = base
    .replace(/[\s._-]*(?:v|ver|version)\s*\d+$/i, '')
    .replace(/\s*\((?:v?\d+)\)$/i, '')
    .trim();
  const displayTitle = stripped || base;
  const normalizedTitle = displayTitle.toLowerCase().replace(/\s+/g, ' ');
  return { normalizedTitle, displayTitle };
}

export async function parseDocumentBuffer(
  buffer: Buffer,
  filename: string,
  mimeType: string,
): Promise<ParsedDocument> {
  const ext = path.extname(filename).toLowerCase();

  if (ext === '.pdf' || mimeType === 'application/pdf') {
    return parsePdfBuffer(buffer);
  }
  if (
    ext === '.docx' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return parseDocxBuffer(buffer);
  }
  if (ext === '.csv' || ext === '.tsv' || mimeType === 'text/csv') {
    return parseCsvText(buffer.toString('utf8'));
  }
  if (ext === '.md' || ext === '.markdown' || ext === '.txt' || mimeType.startsWith('text/')) {
    return parsePlainOrMarkdownText(buffer.toString('utf8'));
  }

  throw new Error(
    `Unsupported file format "${ext || mimeType}". Supported formats: PDF, DOCX, Markdown, TXT, CSV/TSV.`,
  );
}

interface RawDocRow {
  id: string;
  family_id: string;
  user_id: string;
  version: number;
  filename: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  storage_path: string;
  is_active: number;
  page_count: number;
  table_count: number;
  chunk_count: number;
  brief_json: string;
  created_at: string;
  display_title?: string;
}

function mapVersionRow(row: RawDocRow): DocumentVersionSummary {
  return {
    id: row.id,
    familyId: row.family_id,
    version: row.version,
    filename: row.filename,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    isActive: row.is_active === 1,
    chunkCount: row.chunk_count,
    tableCount: row.table_count,
    pageCount: row.page_count,
    sha256: row.sha256,
    brief: JSON.parse(row.brief_json) as DocumentBrief,
    createdAt: row.created_at,
  };
}

export async function ingestDocumentForUser(params: {
  db: AppDatabase;
  config: AppConfig;
  userId: string;
  filename: string;
  mimeType: string;
  buffer: Buffer;
  targetFamilyId?: string;
}): Promise<DocumentFamilyGroup> {
  const { db, config, userId, filename, mimeType, buffer, targetFamilyId } = params;
  const safeFilename = path.basename(filename).replace(/[^\w.\- ()]/g, '_') || 'document.txt';

  const parsed = await parseDocumentBuffer(buffer, safeFilename, mimeType);
  const chunks = chunkParsedBlocks(parsed.blocks);
  if (chunks.length === 0) {
    throw new Error('Could not extract any readable text or tables from this document.');
  }

  const brief = buildDocumentBrief(safeFilename, parsed, chunks);
  const embeddingTexts = chunks.map((c) =>
    c.sectionHeading ? `${c.sectionHeading}\n${c.content}` : c.content,
  );
  const embedResult = await embedTexts(embeddingTexts, config);

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const documentId = crypto.randomUUID();
  const now = new Date().toISOString();

  // Persist raw file isolated under userId/documentId
  const userDir = path.join(config.uploadsDir, userId);
  fs.mkdirSync(userDir, { recursive: true });
  const storagePath = path.join(userDir, `${documentId}_${safeFilename}`);
  fs.writeFileSync(storagePath, buffer);

  let familyId = '';

  try {
    familyId = withTransaction(db, () => {
      let resolvedFamilyId: string | undefined;

      if (targetFamilyId) {
        const fam = db
          .prepare('SELECT id FROM document_families WHERE id = ? AND user_id = ?')
          .get(targetFamilyId, userId) as { id: string } | undefined;
        if (!fam) {
          throw new Error('Target document family not found');
        }
        resolvedFamilyId = fam.id;
      } else {
        const { normalizedTitle, displayTitle } = normalizeFamilyTitle(safeFilename);
        const existing = db
          .prepare('SELECT id FROM document_families WHERE user_id = ? AND normalized_title = ?')
          .get(userId, normalizedTitle) as { id: string } | undefined;

        if (existing) {
          resolvedFamilyId = existing.id;
        } else {
          resolvedFamilyId = crypto.randomUUID();
          db.prepare(
            'INSERT INTO document_families (id, user_id, normalized_title, display_title, created_at) VALUES (?, ?, ?, ?, ?)',
          ).run(resolvedFamilyId, userId, normalizedTitle, displayTitle, now);
        }
      }

      const maxRow = db
        .prepare('SELECT COALESCE(MAX(version), 0) AS max_ver FROM documents WHERE family_id = ? AND user_id = ?')
        .get(resolvedFamilyId, userId) as { max_ver: number };
      const nextVersion = (maxRow?.max_ver ?? 0) + 1;

      // Supersede all prior versions in this family so old versions never answer queries
      db.prepare('UPDATE documents SET is_active = 0 WHERE family_id = ? AND user_id = ?').run(
        resolvedFamilyId,
        userId,
      );

      db.prepare(
        `INSERT INTO documents (
          id, family_id, user_id, version, filename, mime_type, size_bytes,
          sha256, storage_path, is_active, page_count, table_count, chunk_count, brief_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
      ).run(
        documentId,
        resolvedFamilyId,
        userId,
        nextVersion,
        safeFilename,
        mimeType,
        buffer.byteLength,
        sha256,
        storagePath,
        parsed.pageCount,
        parsed.tableCount,
        chunks.length,
        JSON.stringify(brief),
        now,
      );

      const insertChunk = db.prepare(
        `INSERT INTO chunks (
          id, document_id, family_id, user_id, chunk_index, page_number,
          section_heading, is_table, content, embedding, embedding_dim, embedding_model, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const insertFts = db.prepare(
        'INSERT INTO chunks_fts (chunk_id, user_id, document_id, family_id, content) VALUES (?, ?, ?, ?, ?)',
      );

      for (let i = 0; i < chunks.length; i++) {
        const c = chunks[i]!;
        const chunkId = crypto.randomUUID();
        const vec = embedResult.vectors[i]!;
        const searchable = c.sectionHeading ? `${c.sectionHeading}\n${c.content}` : c.content;

        insertChunk.run(
          chunkId,
          documentId,
          resolvedFamilyId,
          userId,
          c.chunkIndex,
          c.pageNumber,
          c.sectionHeading,
          c.isTable ? 1 : 0,
          c.content,
          serializeVector(vec),
          embedResult.dim,
          embedResult.model,
          now,
        );
        insertFts.run(chunkId, userId, documentId, resolvedFamilyId, searchable);
      }

      return resolvedFamilyId;
    });
  } catch (err) {
    fs.rmSync(storagePath, { force: true });
    throw err;
  }

  const family = getDocumentFamilyForUser(db, userId, familyId);
  if (!family) throw new Error('Failed to load ingested document family');
  return family;
}

export function listDocumentsForUser(db: AppDatabase, userId: string): DocumentFamilyGroup[] {
  const families = db
    .prepare('SELECT id, display_title, created_at FROM document_families WHERE user_id = ? ORDER BY created_at DESC')
    .all(userId) as { id: string; display_title: string; created_at: string }[];

  if (families.length === 0) return [];

  const docs = db
    .prepare('SELECT * FROM documents WHERE user_id = ? ORDER BY version DESC')
    .all(userId) as unknown as RawDocRow[];

  const docsByFamily = new Map<string, DocumentVersionSummary[]>();
  for (const row of docs) {
    const arr = docsByFamily.get(row.family_id) ?? [];
    arr.push(mapVersionRow(row));
    docsByFamily.set(row.family_id, arr);
  }

  const groups: DocumentFamilyGroup[] = [];
  for (const fam of families) {
    const versions = docsByFamily.get(fam.id) ?? [];
    if (versions.length === 0) continue;
    const activeVersion = versions.find((v) => v.isActive) ?? versions[0]!;
    groups.push({
      familyId: fam.id,
      title: fam.display_title,
      activeVersion,
      versions,
    });
  }
  return groups;
}

export function getDocumentFamilyForUser(
  db: AppDatabase,
  userId: string,
  familyId: string,
): DocumentFamilyGroup | null {
  const fam = db
    .prepare('SELECT id, display_title FROM document_families WHERE id = ? AND user_id = ?')
    .get(familyId, userId) as { id: string; display_title: string } | undefined;
  if (!fam) return null;

  const docs = db
    .prepare('SELECT * FROM documents WHERE family_id = ? AND user_id = ? ORDER BY version DESC')
    .all(familyId, userId) as unknown as RawDocRow[];
  if (docs.length === 0) return null;

  const versions = docs.map(mapVersionRow);
  const activeVersion = versions.find((v) => v.isActive) ?? versions[0]!;
  return {
    familyId: fam.id,
    title: fam.display_title,
    activeVersion,
    versions,
  };
}

export function activateDocumentVersionForUser(
  db: AppDatabase,
  userId: string,
  documentId: string,
): DocumentFamilyGroup | null {
  const doc = db
    .prepare('SELECT id, family_id FROM documents WHERE id = ? AND user_id = ?')
    .get(documentId, userId) as { id: string; family_id: string } | undefined;
  if (!doc) return null;

  withTransaction(db, () => {
    db.prepare('UPDATE documents SET is_active = 0 WHERE family_id = ? AND user_id = ?').run(
      doc.family_id,
      userId,
    );
    db.prepare('UPDATE documents SET is_active = 1 WHERE id = ? AND user_id = ?').run(
      doc.id,
      userId,
    );
  });

  return getDocumentFamilyForUser(db, userId, doc.family_id);
}

function scrubDeletedDocumentCitations(
  db: AppDatabase,
  userId: string,
  deletedDocIds: Set<string>,
): void {
  if (deletedDocIds.size === 0) return;

  const messages = db
    .prepare('SELECT id, citations_json FROM chat_messages WHERE user_id = ? AND citations_json != \'[]\'')
    .all(userId) as { id: string; citations_json: string }[];

  const updateStmt = db.prepare('UPDATE chat_messages SET citations_json = ? WHERE id = ? AND user_id = ?');

  for (const msg of messages) {
    let parsed: Citation[];
    try {
      parsed = JSON.parse(msg.citations_json) as Citation[];
    } catch {
      continue;
    }
    let changed = false;
    const scrubbed = parsed.map((c) => {
      if (!deletedDocIds.has(c.documentId)) return c;
      changed = true;
      return {
        ...c,
        documentTitle: '[Deleted document]',
        filename: '[Deleted]',
        snippet: '[This source document was deleted by its owner.]',
        fullText: '[This source document was deleted by its owner.]',
      };
    });
    if (changed) {
      updateStmt.run(JSON.stringify(scrubbed), msg.id, userId);
    }
  }
}

export function hardDeleteDocumentFamilyForUser(
  db: AppDatabase,
  userId: string,
  familyId: string,
): boolean {
  const docs = db
    .prepare('SELECT id, storage_path FROM documents WHERE family_id = ? AND user_id = ?')
    .all(familyId, userId) as { id: string; storage_path: string }[];

  const fam = db
    .prepare('SELECT id FROM document_families WHERE id = ? AND user_id = ?')
    .get(familyId, userId) as { id: string } | undefined;

  if (!fam && docs.length === 0) return false;

  const deletedDocIds = new Set(docs.map((d) => d.id));

  withTransaction(db, () => {
    db.prepare('DELETE FROM chunks_fts WHERE family_id = ? AND user_id = ?').run(familyId, userId);
    db.prepare('DELETE FROM chunks WHERE family_id = ? AND user_id = ?').run(familyId, userId);
    db.prepare('DELETE FROM documents WHERE family_id = ? AND user_id = ?').run(familyId, userId);
    db.prepare('DELETE FROM document_families WHERE id = ? AND user_id = ?').run(familyId, userId);
    scrubDeletedDocumentCitations(db, userId, deletedDocIds);
  });

  for (const doc of docs) {
    fs.rmSync(doc.storage_path, { force: true });
  }
  return true;
}

export function hardDeleteDocumentVersionForUser(
  db: AppDatabase,
  userId: string,
  documentId: string,
): { deleted: boolean; familyDeleted: boolean } {
  const target = db
    .prepare('SELECT id, family_id, is_active, storage_path FROM documents WHERE id = ? AND user_id = ?')
    .get(documentId, userId) as
    | { id: string; family_id: string; is_active: number; storage_path: string }
    | undefined;

  if (!target) return { deleted: false, familyDeleted: false };

  let familyDeleted = false;

  withTransaction(db, () => {
    db.prepare('DELETE FROM chunks_fts WHERE document_id = ? AND user_id = ?').run(target.id, userId);
    db.prepare('DELETE FROM chunks WHERE document_id = ? AND user_id = ?').run(target.id, userId);
    db.prepare('DELETE FROM documents WHERE id = ? AND user_id = ?').run(target.id, userId);
    scrubDeletedDocumentCitations(db, userId, new Set([target.id]));

    const remaining = db
      .prepare('SELECT id FROM documents WHERE family_id = ? AND user_id = ? ORDER BY version DESC')
      .all(target.family_id, userId) as { id: string }[];

    if (remaining.length === 0) {
      db.prepare('DELETE FROM document_families WHERE id = ? AND user_id = ?').run(
        target.family_id,
        userId,
      );
      familyDeleted = true;
    } else if (target.is_active === 1) {
      // Promote latest remaining version to active
      db.prepare('UPDATE documents SET is_active = 1 WHERE id = ? AND user_id = ?').run(
        remaining[0]!.id,
        userId,
      );
    }
  });

  fs.rmSync(target.storage_path, { force: true });
  return { deleted: true, familyDeleted };
}
