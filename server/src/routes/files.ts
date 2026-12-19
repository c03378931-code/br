import { Router } from 'express';
import fs from 'node:fs';
import { prisma } from '../lib/db.js';
import { notFound } from '../lib/errors.js';
import { firstParam } from '../lib/helpers.js';
import { requireAuth } from '../middleware/auth.js';
import { assertCanAccessDocument } from '../services/documentService.js';
import { resolveStoredPath } from '../lib/storage.js';
import { audit } from '../lib/audit.js';

export const filesRouter = Router();

filesRouter.get('/:id/download', requireAuth, async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const doc = await prisma.document.findUnique({
    where: { id },
    include: { message: { select: { internal: true, thread: { select: { creatorUserId: true } } } } },
  });
  if (!doc) throw notFound('Document not found.');
  assertCanAccessDocument(
    doc,
    req.auth!,
    doc.message ? { internal: doc.message.internal, threadCreatorUserId: doc.message.thread.creatorUserId } : null,
  );

  let filePath: string;
  try {
    filePath = resolveStoredPath(doc.storedName);
  } catch {
    throw notFound('Document file not found.');
  }
  if (!fs.existsSync(filePath)) throw notFound('Document file not found.');

  await audit({ action: 'document.downloaded', entityType: 'Document', entityId: doc.id, metadata: { category: doc.category }, req });

  const asciiName = doc.originalName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const safeType = doc.mimeType === 'application/pdf' || doc.mimeType.startsWith('image/') ? doc.mimeType : 'application/octet-stream';
  res.setHeader('Content-Type', safeType);
  res.setHeader('Content-Length', String(doc.sizeBytes));
  res.setHeader('Content-Disposition', `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(doc.originalName)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  fs.createReadStream(filePath).pipe(res);
});
