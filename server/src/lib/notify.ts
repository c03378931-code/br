import { prisma } from './db.js';
import type { Db } from './db.js';
import { appLink, sendTemplate } from './mailer.js';
import type { EmailContent } from './mailer-types.js';

export type EmailCategory = 'application' | 'message' | 'opportunity' | 'contract';

export interface NotifyEmail extends EmailContent {
  subject: string;
  category: EmailCategory;
  /** Send even if the user disabled email for this category (security / transactional notices). */
  force?: boolean;
}

export interface NotifyInput {
  userId: string;
  type: string;
  title: string;
  body: string;
  link?: string | null;
  email?: NotifyEmail;
}

const PREF_FIELD: Record<EmailCategory, keyof PrefShape> = {
  application: 'emailApplicationUpdates',
  message: 'emailMessages',
  opportunity: 'emailOpportunities',
  contract: 'emailContractMilestones',
};

interface PrefShape {
  emailApplicationUpdates: boolean;
  emailMessages: boolean;
  emailOpportunities: boolean;
  emailContractMilestones: boolean;
}

/** Create an in-app notification and, when requested, send a preference-aware email. */
export async function notifyUser(input: NotifyInput, db: Db = prisma): Promise<void> {
  await db.notification.create({
    data: {
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      link: input.link ?? null,
    },
  });

  if (!input.email) return;
  const user = await db.user.findUnique({
    where: { id: input.userId },
    select: {
      email: true,
      status: true,
      notificationPreference: {
        select: {
          emailApplicationUpdates: true,
          emailMessages: true,
          emailOpportunities: true,
          emailContractMilestones: true,
        },
      },
    },
  });
  if (!user || user.status !== 'ACTIVE') return;
  const prefs = user.notificationPreference;
  const allowed = input.email.force || !prefs || prefs[PREF_FIELD[input.email.category]] !== false;
  if (!allowed) return;
  const email = input.email;
  const content: EmailContent = {
    heading: email.heading,
    paragraphs: email.paragraphs,
    panel: email.panel,
    footnote: email.footnote,
    cta: email.cta ?? (input.link ? { label: 'Open BackerBridge', url: appLink(input.link) } : undefined),
  };
  await sendTemplate(user.email, input.email.category, email.subject, content);
}

/** Notify every active staff member whose role grants the given permission. */
export async function notifyStaffByPermission(
  permission: string,
  input: Omit<NotifyInput, 'userId'>,
  opts: { excludeUserId?: string; db?: Db } = {},
): Promise<number> {
  const db = opts.db ?? prisma;
  const staff = await db.user.findMany({
    where: {
      status: 'ACTIVE',
      role: { isStaff: true, permissions: { some: { permission: { key: permission } } } },
      ...(opts.excludeUserId ? { id: { not: opts.excludeUserId } } : {}),
    },
    select: { id: true },
  });
  for (const member of staff) {
    await notifyUser({ ...input, userId: member.id }, db);
  }
  return staff.length;
}
