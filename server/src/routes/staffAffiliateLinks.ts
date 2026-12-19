import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../lib/audit.js';
import { firstParam, paginationSchema, parseBody, parseQuery } from '../lib/helpers.js';
import { requirePermission } from '../middleware/auth.js';
import {
  CASINO_LINK_STATUSES,
  listStaffCasinoLinks,
  reviewStaffCasinoLink,
} from '../services/casinoLinkService.js';

export const staffAffiliateLinksRouter = Router();

staffAffiliateLinksRouter.get('/casino-links', requirePermission('opportunities.view'), async (req, res) => {
  const q = parseQuery(
    paginationSchema.extend({
      status: z.enum(CASINO_LINK_STATUSES).optional(),
      q: z.string().trim().max(120).optional(),
    }),
    req.query,
  );
  res.json(await listStaffCasinoLinks({ status: q.status, q: q.q, page: q.page, pageSize: q.pageSize }));
});

staffAffiliateLinksRouter.patch('/casino-links/:id', requirePermission('opportunities.manage'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const body = parseBody(
    z.object({
      action: z.enum(['VERIFY', 'REJECT']),
      note: z.string().trim().max(500).optional(),
    }),
    req.body,
  );
  const link = await reviewStaffCasinoLink(id, body.action, body.note, req.auth!.user.id);
  await audit({
    action: body.action === 'VERIFY' ? 'affiliate_link.verified' : 'affiliate_link.rejected',
    entityType: 'CasinoAccountLink',
    entityId: id,
    metadata: { status: link.status, partnerId: link.partnerId, opportunityId: link.opportunityId },
    req,
  });
  res.json({ link });
});
