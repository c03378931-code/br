import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';

export type FileKind = 'image' | 'pdf';

export interface DetectedType {
  mime: string;
  ext: string;
  kind: FileKind;
}

/** Detect allowed file types from magic bytes — never trust the client-provided MIME type or extension. */
export function detectFileType(buffer: Buffer): DetectedType | null {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg', kind: 'image' };
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png', kind: 'image' };
  }
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp', kind: 'image' };
  }
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { mime: 'application/pdf', ext: 'pdf', kind: 'pdf' };
  }
  return null;
}

export function sha256Buffer(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function ensureUploadDir(): string {
  const dir = config.uploadDir;
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Stored filenames are always server-generated hex + safe extension. */
export function newStoredName(ext: string): string {
  return `${crypto.randomBytes(16).toString('hex')}.${ext}`;
}

export function resolveStoredPath(storedName: string): string {
  // Defensive: stored names must be simple file names (no traversal).
  if (!/^[a-f0-9]{16,64}\.[a-z0-9]{2,5}$/.test(storedName)) {
    throw new Error('Invalid stored file name');
  }
  return path.join(config.uploadDir, storedName);
}

export async function writeStoredFile(storedName: string, buffer: Buffer): Promise<void> {
  ensureUploadDir();
  await fsp.writeFile(resolveStoredPath(storedName), buffer, { flag: 'wx' });
}

export async function removeStoredFile(storedName: string): Promise<void> {
  try {
    await fsp.unlink(resolveStoredPath(storedName));
  } catch {
    // already gone
  }
}

export function storedFileExists(storedName: string): boolean {
  try {
    return fs.existsSync(resolveStoredPath(storedName));
  } catch {
    return false;
  }
}

export function sanitizeOriginalName(name: string): string {
  const base = path.basename(name || 'file');
  // Strip control characters and quotes; keep it readable.
  return base.replace(/[\u0000-\u001f\u007f"\\/:*?<>|]/g, '_').slice(0, 140) || 'file';
}
