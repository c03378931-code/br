import rateLimit from 'express-rate-limit';
import type { Request, Response } from 'express';
import { config } from '../config.js';

function tooMany(_req: Request, res: Response): void {
  res.status(429).json({
    error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a few minutes and try again.' },
  });
}

export function createLimiters() {
  const enabled = config.rateLimitsEnabled;
  const pass = (_req: Request, _res: Response, next: () => void) => next();

  const api = enabled
    ? rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: config.apiRateMax,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        handler: tooMany,
      })
    : pass;

  const auth = enabled
    ? rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: config.authRateMax,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        handler: tooMany,
      })
    : pass;

  const contact = enabled
    ? rateLimit({
        windowMs: 60 * 60 * 1000,
        limit: 10,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        handler: tooMany,
      })
    : pass;

  const upload = enabled
    ? rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 120,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        handler: tooMany,
      })
    : pass;

  return { api, auth, contact, upload };
}
