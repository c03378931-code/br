import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
/** Server package root (works from both src/ via tsx and dist/ via tsup). */
export const SERVER_ROOT = path.resolve(here, '..');
export const REPO_ROOT = path.resolve(SERVER_ROOT, '..');

// Load environment: repo-root .env first, then server/.env. Existing env vars win.
for (const candidate of [path.join(REPO_ROOT, '.env'), path.join(SERVER_ROOT, '.env')]) {
  if (fs.existsSync(candidate)) dotenv.config({ path: candidate, override: false, quiet: true });
}

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

function num(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export const config = {
  get nodeEnv() {
    return process.env.NODE_ENV ?? 'development';
  },
  get isProd() {
    return this.nodeEnv === 'production';
  },
  get isTest() {
    return this.nodeEnv === 'test';
  },
  get port() {
    return num(process.env.PORT, 4000);
  },
  get appUrl() {
    return (process.env.APP_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
  },
  /** Extra allowed origins for CSRF origin checks (comma separated). */
  get allowedOrigins() {
    return (process.env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  },
  get cookieSecure() {
    return bool(process.env.COOKIE_SECURE, this.isProd);
  },
  get sessionTtlDays() {
    return num(process.env.SESSION_TTL_DAYS, 7);
  },
  get mfaIssuer() {
    return process.env.MFA_ISSUER ?? 'BackerBridge';
  },
  get trustProxy() {
    return bool(process.env.TRUST_PROXY, false);
  },
  get uploadDir() {
    return path.resolve(SERVER_ROOT, process.env.UPLOAD_DIR ?? './storage/uploads');
  },
  get maxUploadBytes() {
    return num(process.env.MAX_UPLOAD_MB, 10) * 1024 * 1024;
  },
  get emailMode(): 'console' | 'smtp' | 'resend' {
    const mode = (process.env.EMAIL_MODE ?? 'console').toLowerCase();
    return mode === 'smtp' || mode === 'resend' ? mode : 'console';
  },
  get resend() {
    return {
      apiKey: process.env.RESEND_API_KEY ?? '',
      from: process.env.EMAIL_FROM || process.env.SMTP_FROM || 'BackerBridge <no-reply@backerbridge.example>',
    };
  },
  get smtp() {
    return {
      host: process.env.SMTP_HOST ?? '',
      port: num(process.env.SMTP_PORT, 587),
      secure: bool(process.env.SMTP_SECURE, false),
      user: process.env.SMTP_USER ?? '',
      pass: process.env.SMTP_PASS ?? '',
      from: process.env.SMTP_FROM ?? 'BackerBridge <no-reply@backerbridge.example>',
    };
  },
  get contactInbox() {
    return process.env.CONTACT_INBOX ?? '';
  },
  get rateLimitsEnabled() {
    return bool(process.env.RATE_LIMITS_ENABLED, !this.isTest);
  },
  get autoAssignApplications() {
    return bool(process.env.AUTO_ASSIGN_APPLICATIONS, true);
  },
  get authRateMax() {
    return num(process.env.AUTH_RATE_MAX, 30);
  },
  get apiRateMax() {
    return num(process.env.API_RATE_MAX, 1200);
  },
  get loginLockThreshold() {
    return num(process.env.LOGIN_LOCK_THRESHOLD, 5);
  },
  get loginLockMinutes() {
    return num(process.env.LOGIN_LOCK_MINUTES, 15);
  },
  get serveClient() {
    return bool(process.env.SERVE_CLIENT, this.isProd);
  },
  get clientDist() {
    return path.resolve(process.env.CLIENT_DIST ?? path.join(REPO_ROOT, 'client', 'dist'));
  },
  get dataRetentionYears() {
    return num(process.env.DATA_RETENTION_YEARS, 7);
  },
};

/**
 * 32-byte key used for AES-256-GCM encryption of MFA secrets at rest.
 * Must be provided in production (hex-64 or base64-32). In development a
 * deterministic local-only key is derived so the app still boots; never use
 * that behaviour in production.
 */
export function getEncryptionKey(): Buffer {
  const raw = process.env.ENCRYPTION_KEY?.trim();
  if (raw) {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, 'hex');
    const b = Buffer.from(raw, 'base64');
    if (b.length === 32) return b;
    throw new Error('ENCRYPTION_KEY must be 32 bytes encoded as 64 hex characters or base64.');
  }
  if (config.isProd) throw new Error('ENCRYPTION_KEY is required when NODE_ENV=production.');
  return crypto.createHash('sha256').update('backerbridge-local-development-key').digest();
}

export function assertProductionConfig(): void {
  if (!config.isProd) return;
  const problems: string[] = [];
  if (!process.env.ENCRYPTION_KEY) problems.push('ENCRYPTION_KEY is required');
  if (!process.env.APP_URL || config.appUrl.startsWith('http://localhost')) {
    problems.push('APP_URL must be set to the public HTTPS origin');
  }
  if (config.emailMode === 'smtp' && (!config.smtp.host || !config.smtp.from)) {
    problems.push('SMTP_HOST and SMTP_FROM are required when EMAIL_MODE=smtp');
  }
  if (config.emailMode === 'resend' && (!config.resend.apiKey || (!process.env.EMAIL_FROM && !process.env.SMTP_FROM))) {
    problems.push('RESEND_API_KEY and EMAIL_FROM are required when EMAIL_MODE=resend');
  }
  if (problems.length) {
    throw new Error(`Invalid production configuration:\n - ${problems.join('\n - ')}`);
  }
}
