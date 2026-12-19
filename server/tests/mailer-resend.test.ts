import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/db.js';
import { sendMail } from '../src/lib/mailer.js';
import { ensureBaseData, resetDb } from './helpers.js';

const message = { to: 'creator@example.com', subject: 'Hello', html: '<p>Hi</p>', text: 'Hi', template: 'test' };

beforeAll(async () => {
  await ensureBaseData();
});

beforeEach(async () => {
  await resetDb();
  process.env.EMAIL_MODE = 'resend';
  process.env.RESEND_API_KEY = 're_test_key';
  process.env.EMAIL_FROM = 'BackerBridge <no-reply@example.com>';
});

afterEach(() => {
  process.env.EMAIL_MODE = 'console';
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;
  vi.unstubAllGlobals();
});

describe('resend email mode', () => {
  it('posts to the Resend API and marks the outbox row SENT', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{"id":"1"}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await sendMail(message);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers.Authorization).toBe('Bearer re_test_key');
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ from: 'BackerBridge <no-reply@example.com>', to: ['creator@example.com'], subject: 'Hello' });
    const row = await prisma.emailOutbox.findFirstOrThrow({ where: { to: message.to } });
    expect(row.status).toBe('SENT');
  });

  it('marks the outbox row FAILED with the provider error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('domain not verified', { status: 403 })));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await sendMail(message);
    const row = await prisma.emailOutbox.findFirstOrThrow({ where: { to: message.to } });
    expect(row.status).toBe('FAILED');
    expect(row.error).toContain('403');
  });
});
