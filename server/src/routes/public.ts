import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/db.js';
import { config } from '../config.js';
import { badRequest, notFound } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { parseBody, parseQuery } from '../lib/helpers.js';
import { notifyStaffByPermission } from '../lib/notify.js';
import { sendTemplate } from '../lib/mailer.js';
import { submitSuspensionAppeal } from '../services/suspensionService.js';

export const publicRouter = Router();

publicRouter.get('/health', async (_req, res) => {
  let db = 'ok';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    db = 'unavailable';
  }
  res.status(db === 'ok' ? 200 : 503).json({
    ok: db === 'ok',
    service: 'BackerBridge API',
    database: db,
    time: new Date().toISOString(),
  });
});

// Only creator reviews explicitly approved by staff are public. No sample or seeded reviews.
publicRouter.get('/reviews', async (req, res) => {
  const query = parseQuery(z.object({ limit: z.coerce.number().int().min(1).max(12).default(6) }), req.query);
  const [items, aggregate, total] = await Promise.all([
    prisma.creatorReview.findMany({
      where: { status: 'APPROVED' },
      orderBy: [{ moderatedAt: 'desc' }, { createdAt: 'desc' }],
      take: query.limit,
      select: { id: true, displayName: true, rating: true, title: true, body: true, moderatedAt: true },
    }),
    prisma.creatorReview.aggregate({ where: { status: 'APPROVED' }, _avg: { rating: true } }),
    prisma.creatorReview.count({ where: { status: 'APPROVED' } }),
  ]);
  res.json({
    items,
    total,
    averageRating: aggregate._avg.rating === null ? null : Math.round(aggregate._avg.rating * 10) / 10,
  });
});

// ---------------------------------------------------------------------------
// Public contact form
// ---------------------------------------------------------------------------
const contactSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name.').max(120),
  email: z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, 'Enter a valid email address.'),
  userType: z.enum(['CREATOR', 'PARTNER', 'OTHER']).optional().default('OTHER'),
  subject: z.string().trim().min(3, 'Enter a subject.').max(140),
  message: z.string().trim().min(10, 'Write a message of at least 10 characters.').max(5000),
  website: z.string().max(200).optional().default(''),
});

// Suspended accounts can appeal without signing in. The response is identical for
// every email so the endpoint cannot reveal which accounts exist or are suspended.
publicRouter.post('/suspension-appeals', async (req, res) => {
  const body = parseBody(
    z.object({
      email: z.string().trim().email('Enter the email address on your account.').max(254),
      message: z.string().trim().min(10, 'Explain your appeal in at least 10 characters.').max(2000),
      website: z.string().max(200).optional().default(''),
    }),
    req.body,
  );
  if (body.website) throw badRequest('Appeal could not be processed.');
  await submitSuspensionAppeal(body.email, body.message);
  res.status(201).json({
    ok: true,
    message: 'Your appeal has been received. If the account is suspended, our team will review it and reply by email.',
  });
});

publicRouter.post('/contact', async (req, res) => {
  const body = parseBody(contactSchema, req.body);
  if (body.website) throw badRequest('Message could not be processed.');

  const saved = await prisma.contactMessage.create({
    data: { name: body.name, email: body.email, userType: body.userType, subject: body.subject, message: body.message },
  });
  await audit({ action: 'contact.message_received', entityType: 'ContactMessage', entityId: saved.id, metadata: { userType: body.userType }, req });

  const typeLabel = body.userType === 'CREATOR' ? 'Creator' : body.userType === 'PARTNER' ? 'Partner / Operator' : 'Other';
  await notifyStaffByPermission('messages.view', {
    type: 'CONTACT_MESSAGE',
    title: `New contact enquiry: ${body.subject}`,
    body: `${body.name} (${typeLabel}) — ${body.email}`,
    link: '/staff/contact',
  });

  await sendTemplate(body.email, 'contact_ack', 'We received your message — BackerBridge', {
    heading: 'Thanks for reaching out',
    paragraphs: [
      `Hi ${body.name}, thank you for contacting BackerBridge. Your message has been received by our team.`,
      'We aim to respond to all enquiries within two business days. If your question relates to an existing application or partnership, please include your reference number in any follow-up.',
    ],
    panel: { label: 'Your message', lines: [`Subject: ${body.subject}`, body.message.length > 400 ? `${body.message.slice(0, 400)}…` : body.message] },
    footnote: 'This is an automated confirmation. Please do not reply directly to this email.',
  });

  res.status(201).json({
    ok: true,
    message: 'Thank you — your message has been received. Our team will be in touch shortly.',
  });
});

// ---------------------------------------------------------------------------
// Development outbox (non-production + console email mode only)
// ---------------------------------------------------------------------------
function devOutboxEnabled(): boolean {
  return config.emailMode === 'console' && !config.isProd;
}

publicRouter.get('/dev/outbox', async (req, res) => {
  if (!devOutboxEnabled()) throw notFound('Not found.');
  const q = parseQuery(
    z.object({
      limit: z.coerce.number().int().min(1).max(100).default(30),
      to: z.string().trim().max(254).optional(),
    }),
    req.query,
  );
  const items = await prisma.emailOutbox.findMany({
    where: q.to ? { to: { contains: q.to.toLowerCase() } } : {},
    orderBy: { createdAt: 'desc' },
    take: q.limit,
  });
  res.json({
    mode: config.emailMode,
    items: items.map((m) => ({
      id: m.id,
      to: m.to,
      subject: m.subject,
      template: m.template,
      status: m.status,
      html: m.html,
      text: m.text,
      createdAt: m.createdAt,
    })),
  });
});

publicRouter.delete('/dev/outbox', async (_req, res) => {
  if (!devOutboxEnabled()) throw notFound('Not found.');
  await prisma.emailOutbox.deleteMany({});
  res.json({ ok: true });
});
