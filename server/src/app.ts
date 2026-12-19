import express from 'express';
import compression from 'compression';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { attachAuth, requireStaff } from './middleware/auth.js';
import { csrfProtection, ensureCsrfCookie } from './middleware/csrf.js';
import { createLimiters } from './middleware/rateLimit.js';
import { apiNotFound, errorHandler } from './middleware/error.js';
import { authRouter } from './routes/auth.js';
import { accountRouter } from './routes/account.js';
import { creatorRouter } from './routes/creator.js';
import { staffDashboardRouter } from './routes/staffDashboard.js';
import { staffApplicationsRouter } from './routes/staffApplications.js';
import { staffPartnersRouter } from './routes/staffPartners.js';
import { staffOpportunitiesRouter } from './routes/staffOpportunities.js';
import { staffDealsRouter } from './routes/staffDeals.js';
import { staffMessagesRouter } from './routes/staffMessages.js';
import { staffAdminRouter } from './routes/staffAdmin.js';
import { staffAffiliateLinksRouter } from './routes/staffAffiliateLinks.js';
import { staffAssignmentsRouter } from './routes/staffAssignments.js';
import { filesRouter } from './routes/files.js';
import { publicRouter } from './routes/public.js';

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use(compression());

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          upgradeInsecureRequests: config.isProd ? [] : null,
        },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(ensureCsrfCookie);
  app.use(attachAuth);
  app.use('/api', csrfProtection);

  const limiters = createLimiters();
  app.use('/api', limiters.api);
  app.use('/api/auth', limiters.auth);
  app.use('/api/suspension-appeals', limiters.contact);
  app.use('/api/creator/files', limiters.upload);
  app.use('/api/staff/files', limiters.upload);

  // Public + auth
  app.use('/api/auth', authRouter);
  app.use('/api/account', accountRouter);
  app.use('/api/creator', creatorRouter);
  app.use('/api/files', filesRouter);

  // Staff (MFA mandatory, permission checks per route)
  const staff = express.Router();
  staff.use(requireStaff);
  staff.use(staffDashboardRouter);
  staff.use(staffApplicationsRouter);
  staff.use(staffPartnersRouter);
  staff.use(staffOpportunitiesRouter);
  staff.use(staffDealsRouter);
  staff.use(staffMessagesRouter);
  staff.use(staffAdminRouter);
  staff.use(staffAffiliateLinksRouter);
  staff.use(staffAssignmentsRouter);
  app.use('/api/staff', staff);

  // Public api (health, contact, dev outbox)
  app.use('/api', publicRouter);

  app.use('/api', apiNotFound);

  // Optional production static hosting of the built client.
  const dist = config.clientDist;
  const indexHtml = path.join(dist, 'index.html');
  if (config.serveClient && fs.existsSync(indexHtml)) {
    app.use(
      express.static(dist, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (req.path.startsWith('/api')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtml);
    });
  }

  app.use(errorHandler);
  return app;
}
