import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/db.js';
import type { Db } from '../lib/db.js';
import { AppError, badRequest, forbidden, notFound, unprocessable } from '../lib/errors.js';
import { config } from '../config.js';
import {
  detectFileType,
  newStoredName,
  removeStoredFile,
  sanitizeOriginalName,
  sha256Buffer,
  writeStoredFile,
  type FileKind,
} from '../lib/storage.js';
import { audit } from '../lib/audit.js';

export const CREATOR_UPLOAD_CATEGORIES = ['ANALYTICS_SCREENSHOT', 'SUPPORTING_DOCUMENT', 'MESSAGE_ATTACHMENT'] as const;
export const STAFF_UPLOAD_CATEGORIES = [
  'MESSAGE_ATTACHMENT',
  'CONTRACT',
  'PARTNER_EVIDENCE',
  'STAFF_DOCUMENT',
] as const;

const ALLOWED_KINDS: Record<string, FileKind[]> = {
  ANALYTICS_SCREENSHOT: ['image'],
  SUPPORTING_DOCUMENT: ['image', 'pdf'],
  MESSAGE_ATTACHMENT: ['image', 'pdf'],
  CONTRACT: ['pdf', 'image'],
  PARTNER_EVIDENCE: ['pdf', 'image'],
  STAFF_DOCUMENT: ['pdf', 'image'],
};

export interface UploadFileInput {
  buffer: Buffer;
  originalname: string;
  size: number;
}

export interface StoreDocumentInput {
  file: UploadFileInput;
  uploadedById: string;
  ownerId: string;
  category: string;
  visibility?: 'CREATOR_AND_STAFF' | 'STAFF_ONLY';
  creatorProfileId?: string | null;
  applicationId?: string | null;
  partnerId?: string | null;
  opportunityId?: string | null;
  section?: string | null;
}

export function documentMeta(doc: {
  id: string;
  category: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt?: Date;
  visibility?: string;
  section?: string | null;
  uploadedById?: string;
}) {
  return {
    id: doc.id,
    category: doc.category,
    originalName: doc.originalName,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    createdAt: doc.createdAt,
    visibility: doc.visibility,
    section: doc.section ?? null,
    uploadedById: doc.uploadedById,
  };
}

/** Validate and privately store an uploaded file, creating its Document record. */
export async function storeDocument(input: StoreDocumentInput, db: Db = prisma) {
  const { file } = input;
  if (!file || !file.buffer || file.buffer.length === 0) throw badRequest('No file was uploaded.', 'FILE_MISSING');
  if (file.size > config.maxUploadBytes) {
    throw new AppError(413, 'FILE_TOO_LARGE', `File is too large. Maximum size is ${Math.round(config.maxUploadBytes / (1024 * 1024))} MB.`);
  }
  const allowed = ALLOWED_KINDS[input.category];
  if (!allowed) throw unprocessable('Unsupported document category.', { category: 'Invalid category.' });

  const detected = detectFileType(file.buffer);
  if (!detected) {
    throw unprocessable('Only PNG, JPEG, WebP images and PDF documents are accepted.', { file: 'Unsupported or unsafe file type.' });
  }
  if (!allowed.includes(detected.kind)) {
    throw unprocessable(
      input.category === 'ANALYTICS_SCREENSHOT'
        ? 'Analytics screenshots must be PNG, JPEG or WebP images.'
        : 'This upload must be an image or PDF document.',
      { file: 'File type not allowed for this category.' },
    );
  }

  const storedName = newStoredName(detected.ext);
  await writeStoredFile(storedName, file.buffer);

  try {
    const doc = await db.document.create({
      data: {
        ownerId: input.ownerId,
        uploadedById: input.uploadedById,
        creatorProfileId: input.creatorProfileId ?? null,
        applicationId: input.applicationId ?? null,
        partnerId: input.partnerId ?? null,
        opportunityId: input.opportunityId ?? null,
        category: input.category,
        section: input.section ?? null,
        originalName: sanitizeOriginalName(file.originalname),
        storedName,
        mimeType: detected.mime,
        sizeBytes: file.buffer.length,
        checksumSha256: sha256Buffer(file.buffer),
        visibility: input.visibility ?? 'CREATOR_AND_STAFF',
      },
    });
    await audit({
      actorId: input.uploadedById,
      action: 'document.uploaded',
      entityType: 'Document',
      entityId: doc.id,
      metadata: { category: doc.category, applicationId: doc.applicationId, partnerId: doc.partnerId, opportunityId: doc.opportunityId },
    });
    return doc;
  } catch (err) {
    await removeStoredFile(storedName);
    throw err;
  }
}

export async function deleteDocument(doc: { id: string; storedName: string }, db: Db = prisma): Promise<void> {
  await db.document.delete({ where: { id: doc.id } });
  await removeStoredFile(doc.storedName);
}

export type DocumentWithOwner = Prisma.DocumentGetPayload<{}>;

/**
 * Decide whether an authenticated principal may download a document.
 *  - Creators: only their own documents, never STAFF_ONLY items.
 *  - Staff: access is scoped to the domain the document belongs to, so e.g. an
 *    Application Reviewer cannot read partner licence evidence or contract files.
 */
export interface MessageDocumentContext {
  internal: boolean;
  threadCreatorUserId: string;
}

export function assertCanAccessDocument(
  doc: Pick<DocumentWithOwner, 'ownerId' | 'visibility' | 'category' | 'partnerId' | 'opportunityId' | 'uploadedById' | 'messageId'>,
  auth: NonNullable<import('express').Request['auth']>,
  messageContext?: MessageDocumentContext | null,
): void {
  if (auth.user.isStaff) {
    if (auth.user.roleKey === 'SUPER_ADMIN') return;
    const has = (p: string) => auth.permissions.has(p);
    const anyPerm = ['applications.view', 'partners.view', 'opportunities.view', 'messages.view', 'dashboard.view'].some(has);
    if (!anyPerm) throw forbidden('You do not have permission to access this document.');

    let required: string[] | null = null;
    if (doc.category === 'PARTNER_EVIDENCE') required = ['partners.view'];
    else if (doc.category === 'CONTRACT') required = ['opportunities.view'];
    else if (doc.category === 'MESSAGE_ATTACHMENT') required = doc.uploadedById === auth.user.id ? null : ['messages.view'];
    else if (doc.category === 'ANALYTICS_SCREENSHOT' || doc.category === 'SUPPORTING_DOCUMENT') required = ['applications.view'];
    else if (doc.category === 'STAFF_DOCUMENT') {
      if (doc.partnerId) required = ['partners.view'];
      else if (doc.opportunityId) required = ['opportunities.view'];
    }
    if (required && !required.some(has)) {
      throw forbidden('You do not have permission to access this document.', 'DOCUMENT_FORBIDDEN');
    }
    return;
  }
  if (doc.ownerId !== auth.user.id) {
    // A creator may download attachments that staff sent to them on a non-internal message in their own thread.
    const sharedAttachment =
      doc.visibility === 'CREATOR_AND_STAFF' &&
      doc.category === 'MESSAGE_ATTACHMENT' &&
      !!doc.messageId &&
      !!messageContext &&
      !messageContext.internal &&
      messageContext.threadCreatorUserId === auth.user.id;
    if (!sharedAttachment) throw notFound('Document not found.');
  }
  if (doc.visibility === 'STAFF_ONLY') throw notFound('Document not found.');
}

/** Attach previously uploaded, unlinked message attachments to a new message. */
export async function claimAttachments(
  attachmentIds: string[] | undefined,
  senderId: string,
  messageId: string,
  db: Db,
): Promise<number> {
  if (!attachmentIds || attachmentIds.length === 0) return 0;
  const unique = [...new Set(attachmentIds)].slice(0, 5);
  const docs = await db.document.findMany({ where: { id: { in: unique } } });
  if (docs.length !== unique.length) throw badRequest('One or more attachments could not be found. Please re-upload and try again.', 'ATTACHMENT_INVALID');
  for (const doc of docs) {
    if (doc.ownerId !== senderId || doc.uploadedById !== senderId) throw forbidden('You can only attach files you uploaded.', 'ATTACHMENT_FORBIDDEN');
    if (doc.category !== 'MESSAGE_ATTACHMENT') throw badRequest('Only message attachment uploads can be attached to a message.', 'ATTACHMENT_INVALID');
    if (doc.messageId) throw badRequest('An attachment is already linked to another message.', 'ATTACHMENT_USED');
  }
  await db.document.updateMany({ where: { id: { in: unique } }, data: { messageId } });
  return unique.length;
}
