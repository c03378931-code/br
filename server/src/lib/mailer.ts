import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { prisma } from './db.js';

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
  template: string;
}

export type { EmailContent } from './mailer-types.js';
import type { EmailContent } from './mailer-types.js';

export function renderEmail(content: EmailContent): { html: string; text: string } {
  const p = content.paragraphs.map((t) => `<p style="margin:0 0 16px;color:#cbd5e1;font-size:15px;line-height:1.65;">${escapeHtml(t)}</p>`).join('');
  const panel = content.panel
    ? `<div style="margin:0 0 20px;padding:16px 18px;background:#0B1120;border:1px solid #1E293B;border-radius:10px;">
        ${content.panel.label ? `<div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#22D3EE;margin-bottom:6px;font-weight:600;">${escapeHtml(content.panel.label)}</div>` : ''}
        ${content.panel.lines.map((l) => `<div style="color:#e2e8f0;font-size:14px;line-height:1.6;">${escapeHtml(l)}</div>`).join('')}
      </div>`
    : '';
  const cta = content.cta
    ? `<div style="margin:24px 0 8px;"><a href="${escapeHtml(content.cta.url)}" style="display:inline-block;background:#3B82F6;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:8px;">${escapeHtml(content.cta.label)}</a></div>
       <p style="margin:12px 0 0;color:#64748b;font-size:12px;line-height:1.6;word-break:break-all;">If the button does not work, copy this link into your browser:<br/>${escapeHtml(content.cta.url)}</p>`
    : '';
  const footnote = content.footnote
    ? `<p style="margin:24px 0 0;padding-top:18px;border-top:1px solid #1E293B;color:#64748b;font-size:12px;line-height:1.6;">${escapeHtml(content.footnote)}</p>`
    : '';
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(content.heading)}</title>
  </head>
  <body style="margin:0;padding:0;background:#080D19;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(content.paragraphs[0] ?? content.heading)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#080D19;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
            <tr>
              <td style="padding:0 4px 20px;">
                <table role="presentation" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="vertical-align:middle;padding-right:10px;">
                      <span style="display:inline-block;width:34px;height:34px;border-radius:9px;background:#3B82F6;color:#fff;font-weight:800;font-size:17px;text-align:center;line-height:34px;">B</span>
                    </td>
                    <td style="vertical-align:middle;">
                      <span style="color:#ffffff;font-size:19px;font-weight:700;letter-spacing:-0.02em;">Backer<span style="color:#22D3EE;">Bridge</span></span>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="background:#111827;border:1px solid #1E293B;border-radius:14px;padding:32px 30px;">
                <h1 style="margin:0 0 18px;color:#ffffff;font-size:22px;line-height:1.3;font-weight:700;letter-spacing:-0.02em;">${escapeHtml(content.heading)}</h1>
                ${p}
                ${panel}
                ${cta}
                ${footnote}
              </td>
            </tr>
            <tr>
              <td style="padding:20px 6px 0;color:#64748b;font-size:12px;line-height:1.6;text-align:center;">
                BackerBridge — Connecting Creators With Opportunity<br/>
                This is an automated message about your BackerBridge account. Please do not reply directly to this email.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
  const lines = [content.heading, '', ...content.paragraphs, ''];
  if (content.panel) {
    if (content.panel.label) lines.push(`${content.panel.label}:`);
    lines.push(...content.panel.lines, '');
  }
  if (content.cta) lines.push(`${content.cta.label}: ${content.cta.url}`, '');
  if (content.footnote) lines.push(content.footnote, '');
  lines.push('—', 'BackerBridge — Connecting Creators With Opportunity');
  return { html, text: lines.join('\n') };
}

export function appLink(path: string): string {
  return `${config.appUrl}${path.startsWith('/') ? path : `/${path}`}`;
}

type OutboxRow = { id: string };

/** Low-level send: persists to EmailOutbox, then delivers via SMTP when configured. */
export async function sendMail(message: RenderedEmail & { to: string }): Promise<void> {
  const row: OutboxRow = await prisma.emailOutbox.create({
    data: {
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      template: message.template,
      status: 'CAPTURED',
    },
    select: { id: true },
  });

  if (config.emailMode === 'resend') {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.resend.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: config.resend.from,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Resend ${res.status}: ${body.slice(0, 300)}`);
      }
      await prisma.emailOutbox.update({ where: { id: row.id }, data: { status: 'SENT', sentAt: new Date() } });
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Unknown Resend error';
      await prisma.emailOutbox.update({ where: { id: row.id }, data: { status: 'FAILED', error } });
      // eslint-disable-next-line no-console
      console.error(`[mail] Failed to send "${message.subject}" to ${message.to}: ${error}`);
    }
    return;
  }

  if (config.emailMode !== 'smtp') {
    if (!config.isTest) {
      const linkMatch = message.text.match(/https?:\/\/\S+/);
      // eslint-disable-next-line no-console
      console.log(`[mail:dev] to=${message.to} subject="${message.subject}"${linkMatch ? ` link=${linkMatch[0]}` : ''}`);
    }
    return;
  }

  try {
    const transport = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    });
    await transport.sendMail({
      from: config.smtp.from,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
    });
    await prisma.emailOutbox.update({ where: { id: row.id }, data: { status: 'SENT', sentAt: new Date() } });
  } catch (err) {
    const error = err instanceof Error ? err.message : 'Unknown SMTP error';
    await prisma.emailOutbox.update({ where: { id: row.id }, data: { status: 'FAILED', error } });
    // eslint-disable-next-line no-console
    console.error(`[mail] Failed to send "${message.subject}" to ${message.to}: ${error}`);
  }
}

export async function sendTemplate(
  to: string,
  template: string,
  subject: string,
  content: EmailContent,
): Promise<void> {
  const { html, text } = renderEmail(content);
  await sendMail({ to, subject, template, html, text });
}
