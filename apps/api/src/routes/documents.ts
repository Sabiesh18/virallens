import { Router } from 'express';
import multer from 'multer';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/index.js';
import {
  activateDocumentVersionForUser,
  getDocumentFamilyForUser,
  hardDeleteDocumentFamilyForUser,
  hardDeleteDocumentVersionForUser,
  ingestDocumentForUser,
  listDocumentsForUser,
} from '../ingestion/service.js';

export function createDocumentsRouter(db: AppDatabase, config: AppConfig): Router {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxUploadBytes },
  });

  router.get('/', (req, res) => {
    const documents = listDocumentsForUser(db, req.user!.id);
    res.json({ documents });
  });

  router.get('/:familyId', (req, res) => {
    const doc = getDocumentFamilyForUser(db, req.user!.id, req.params.familyId);
    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    res.json({ document: doc });
  });

  router.post('/upload', upload.single('file'), async (req, res, next) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No file uploaded (field name must be "file")' });
        return;
      }

      const targetFamilyId =
        typeof req.body?.familyId === 'string' && req.body.familyId.trim()
          ? req.body.familyId.trim()
          : undefined;

      const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
      const family = await ingestDocumentForUser({
        db,
        config,
        userId: req.user!.id,
        filename: originalName,
        mimeType: req.file.mimetype || 'application/octet-stream',
        buffer: req.file.buffer,
        targetFamilyId,
      });

      res.status(201).json({ document: family });
    } catch (err) {
      if (err instanceof Error && (err.message.includes('Unsupported') || err.message.includes('Could not extract'))) {
        res.status(400).json({ error: err.message });
        return;
      }
      if (err instanceof Error && err.message === 'Target document family not found') {
        res.status(404).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  router.post('/versions/:documentId/activate', (req, res) => {
    const family = activateDocumentVersionForUser(db, req.user!.id, req.params.documentId);
    if (!family) {
      res.status(404).json({ error: 'Document version not found' });
      return;
    }
    res.json({ document: family });
  });

  router.delete('/:familyId', (req, res) => {
    const deleted = hardDeleteDocumentFamilyForUser(db, req.user!.id, req.params.familyId);
    if (!deleted) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    res.json({ deleted: true, familyId: req.params.familyId });
  });

  router.delete('/versions/:documentId', (req, res) => {
    const result = hardDeleteDocumentVersionForUser(db, req.user!.id, req.params.documentId);
    if (!result.deleted) {
      res.status(404).json({ error: 'Document version not found' });
      return;
    }
    res.json(result);
  });

  return router;
}
