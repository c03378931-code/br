import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/db.js';
import type { Db } from '../lib/db.js';
import { badRequest, forbidden, notFound, unprocessable } from '../lib/errors.js';
import { appLink } from '../lib/mailer.js';
import { notifyStaffByPermission, notifyUser } from '../lib/notify.js';
import { claimAttachments } from './documentService.js';
import { audit } from '../lib/audit.js';

const EPOCH = new Date(0);

const messageInclude = {
  sender: { select: { id: true, fullName: true, role: { select: { key: true, isStaff: true } } } },
  attachments: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true, category: true } },
} satisfies Prisma.MessageInclude;

type MessageRow = Prisma.MessageGetPayload<{ include: typeof messageInclude }>;

function serializeMessage(m: MessageRow) {
  const isStaff = m.sender.role.isStaff;
  return {
    id: m.id,
    body: m.body,
    internal: m.internal,
    createdAt: m.createdAt,
    senderId: m.senderId,
    senderName: isStaff ? m.sender.fullName : m.sender.fullName,
    senderIsStaff: isStaff,
    attachments: m.attachments.map((a) => ({
      id: a.id,
      originalName: a.originalName,
      mimeType: a.mimeType,
      sizeBytes: a.sizeBytes,
      category: a.category,
      downloadUrl: `/api/files/${a.id}/download`,
    })),
  };
}

export function excerpt(text: string, max = 280): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

// ---------------------------------------------------------------------------
// Creator-facing
// ---------------------------------------------------------------------------

export async function listCreatorThreads(userId: string, db: Db = prisma) {
  const threads = await db.messageThread.findMany({
    where: { creatorUserId: userId },
    orderBy: [{ lastMessageAt: 'desc' }, { updatedAt: 'desc' }],
    include: {
      participants: { where: { userId } },
      application: { select: { reference: true } },
      messages: { where: { internal: false }, orderBy: { createdAt: 'desc' }, take: 1, include: messageInclude },
    },
  });

  const out = [];
  for (const t of threads) {
    const lastRead = t.participants[0]?.lastReadAt ?? EPOCH;
    const unread = await db.message.count({
      where: { threadId: t.id, internal: false, senderId: { not: userId }, createdAt: { gt: lastRead } },
    });
    const last = t.messages[0];
    out.push({
      id: t.id,
      subject: t.subject,
      applicationReference: t.application?.reference ?? null,
      lastMessageAt: t.lastMessageAt,
      createdAt: t.createdAt,
      unread,
      lastMessage: last
        ? { preview: excerpt(last.body, 140), senderIsStaff: last.sender.role.isStaff, createdAt: last.createdAt }
        : null,
    });
  }
  return out;
}

export async function getThreadForCreator(threadId: string, userId: string, db: Db = prisma) {
  const thread = await db.messageThread.findUnique({
    where: { id: threadId },
    include: {
      application: { select: { reference: true, status: true } },
      messages: { where: { internal: false }, orderBy: { createdAt: 'asc' }, include: messageInclude },
    },
  });
  if (!thread || thread.creatorUserId !== userId) throw notFound('Conversation not found.');

  await db.threadParticipant.upsert({
    where: { threadId_userId: { threadId, userId } },
    create: { threadId, userId, lastReadAt: new Date() },
    update: { lastReadAt: new Date() },
  });

  return {
    id: thread.id,
    subject: thread.subject,
    applicationReference: thread.application?.reference ?? null,
    createdAt: thread.createdAt,
    lastMessageAt: thread.lastMessageAt,
    messages: thread.messages.map(serializeMessage),
  };
}

export async function createThreadByCreator(
  user: { id: string; fullName: string },
  input: { subject?: string; body: string; attachmentIds?: string[] },
  db: Db = prisma,
) {
  const subject = (input.subject?.trim() || 'Message to BackerBridge').slice(0, 120);
  const body = input.body.trim();
  if (body.length < 1) throw unprocessable('Write a message before sending.', { body: 'Message cannot be empty.' });
  if (body.length > 5000) throw unprocessable('Messages are limited to 5,000 characters.', { body: 'Message is too long.' });

  const profile = await db.creatorProfile.findUnique({ where: { userId: user.id }, select: { id: true } });
  const latestApp = profile
    ? await db.application.findFirst({ where: { creatorProfileId: profile.id }, orderBy: { createdAt: 'desc' }, select: { id: true } })
    : null;

  const thread = await prisma.$transaction(async (tx) => {
    const created = await tx.messageThread.create({
      data: {
        subject,
        creatorUserId: user.id,
        createdById: user.id,
        applicationId: latestApp?.id ?? null,
        participants: { create: [{ userId: user.id, lastReadAt: new Date() }] },
      },
    });
    const message = await tx.message.create({ data: { threadId: created.id, senderId: user.id, body } });
    await claimAttachments(input.attachmentIds, user.id, message.id, tx);
    return created;
  });

  await notifyStaffByPermission('messages.send', {
    type: 'NEW_MESSAGE',
    title: `New message from ${user.fullName}`,
    body: `Subject: ${subject}`,
    link: `/staff/messages/${thread.id}`,
  });

  return { id: thread.id };
}

// ---------------------------------------------------------------------------
// Staff-facing
// ---------------------------------------------------------------------------

export async function listStaffThreads(
  staffId: string,
  opts: { page: number; pageSize: number; unreadOnly?: boolean; q?: string },
  db: Db = prisma,
) {
  const where: Prisma.MessageThreadWhereInput = {};
  if (opts.q) {
    where.OR = [
      { subject: { contains: opts.q } },
      { creatorUser: { fullName: { contains: opts.q } } },
      { creatorUser: { email: { contains: opts.q } } },
    ];
  }
  const all = await db.messageThread.findMany({
    where,
    orderBy: [{ lastMessageAt: 'desc' }, { updatedAt: 'desc' }],
    include: {
      creatorUser: { select: { id: true, fullName: true, email: true } },
      participants: { where: { userId: staffId } },
      application: { select: { reference: true } },
      messages: { orderBy: { createdAt: 'desc' }, take: 1, include: messageInclude },
    },
  });

  const rows = [];
  for (const t of all) {
    const lastRead = t.participants[0]?.lastReadAt ?? EPOCH;
    const unread = await db.message.count({
      where: { threadId: t.id, internal: false, senderId: { not: staffId }, createdAt: { gt: lastRead } },
    });
    const last = t.messages[0];
    rows.push({
      id: t.id,
      subject: t.subject,
      creator: t.creatorUser,
      applicationReference: t.application?.reference ?? null,
      lastMessageAt: t.lastMessageAt,
      createdAt: t.createdAt,
      unread,
      lastMessage: last
        ? { preview: excerpt(last.body, 140), internal: last.internal, fromCreator: last.senderId === t.creatorUserId, createdAt: last.createdAt }
        : null,
      _updatedAt: t.updatedAt,
    });
  }
  const filtered = opts.unreadOnly ? rows.filter((r) => r.unread > 0) : rows;
  const total = filtered.length;
  const start = (opts.page - 1) * opts.pageSize;
  const items = filtered.slice(start, start + opts.pageSize).map(({ _updatedAt, ...rest }) => rest);
  return { items, total, page: opts.page, pageSize: opts.pageSize, pages: Math.max(1, Math.ceil(total / opts.pageSize)) };
}

export async function getThreadForStaff(threadId: string, staffId: string, db: Db = prisma) {
  const thread = await db.messageThread.findUnique({
    where: { id: threadId },
    include: {
      creatorUser: { select: { id: true, fullName: true, email: true } },
      application: { select: { id: true, reference: true, status: true } },
      opportunity: { select: { id: true, reference: true } },
      messages: { orderBy: { createdAt: 'asc' }, include: messageInclude },
    },
  });
  if (!thread) throw notFound('Conversation not found.');

  await db.threadParticipant.upsert({
    where: { threadId_userId: { threadId, userId: staffId } },
    create: { threadId, userId: staffId, lastReadAt: new Date() },
    update: { lastReadAt: new Date() },
  });

  return {
    id: thread.id,
    subject: thread.subject,
    creator: thread.creatorUser,
    application: thread.application,
    opportunity: thread.opportunity,
    createdAt: thread.createdAt,
    lastMessageAt: thread.lastMessageAt,
    messages: thread.messages.map(serializeMessage),
  };
}

export async function createThreadByStaff(
  staff: { id: string; fullName: string },
  input: { recipientUserId: string; subject: string; body: string; applicationId?: string | null; opportunityId?: string | null; attachmentIds?: string[] },
  db: Db = prisma,
) {
  const subject = input.subject.trim();
  const body = input.body.trim();
  if (subject.length < 3) throw unprocessable('Enter a subject (at least 3 characters).', { subject: 'Subject is too short.' });
  if (body.length < 1) throw unprocessable('Write a message before sending.', { body: 'Message cannot be empty.' });

  const recipient = await db.user.findUnique({
    where: { id: input.recipientUserId },
    include: { role: { select: { key: true, isStaff: true } } },
  });
  if (!recipient || recipient.status !== 'ACTIVE' || recipient.id === staff.id) {
    throw notFound('Recipient account not found.');
  }
  const recipientLink = `/${recipient.role.isStaff ? 'staff' : 'app'}/messages/`;

  const thread = await prisma.$transaction(async (tx) => {
    const created = await tx.messageThread.create({
      data: {
        subject: subject.slice(0, 120),
        creatorUserId: recipient.id,
        createdById: staff.id,
        applicationId: input.applicationId ?? null,
        opportunityId: input.opportunityId ?? null,
        participants: {
          create: [
            { userId: staff.id, lastReadAt: new Date() },
            { userId: recipient.id, lastReadAt: EPOCH },
          ],
        },
      },
    });
    const message = await tx.message.create({ data: { threadId: created.id, senderId: staff.id, body } });
    await claimAttachments(input.attachmentIds, staff.id, message.id, tx);
    return created;
  });

  const link = `${recipientLink}${thread.id}`;
  await notifyUser(
    {
      userId: recipient.id,
      type: 'NEW_MESSAGE',
      title: `New message: ${subject}`,
      body: 'The BackerBridge team sent you a message.',
      link,
      email: {
        subject: `New message from BackerBridge: ${subject}`,
        category: 'message',
        heading: subject,
        paragraphs: ['The BackerBridge team has sent you a new message through your account.'],
        panel: { label: 'Message preview', lines: [excerpt(body)] },
        cta: { label: 'Read & Reply', url: appLink(link) },
      },
    },
    db,
  );
  await audit({
    actorId: staff.id,
    action: 'message.thread_created',
    entityType: 'MessageThread',
    entityId: thread.id,
    metadata: { recipientUserId: recipient.id, recipientRoleKey: recipient.role.key, subject },
  }, db);
  return { id: thread.id };
}

// ---------------------------------------------------------------------------
// Posting a message in a thread (both perspectives)
// ---------------------------------------------------------------------------

export interface PostMessageSender {
  id: string;
  fullName: string;
  isStaff: boolean;
  roleKey: string;
}

export async function postMessage(
  threadId: string,
  sender: PostMessageSender,
  input: { body: string; internal?: boolean; attachmentIds?: string[] },
  db: Db = prisma,
) {
  const body = input.body.trim();
  const internal = sender.isStaff && input.internal === true;
  if (!body && (!input.attachmentIds || input.attachmentIds.length === 0)) {
    throw unprocessable('Write a message before sending.', { body: 'Message cannot be empty.' });
  }
  if (body.length > 5000) throw unprocessable('Messages are limited to 5,000 characters.', { body: 'Message is too long.' });

  const thread = await db.messageThread.findUnique({
    where: { id: threadId },
    include: {
      creatorUser: { select: { id: true, fullName: true, email: true, role: { select: { isStaff: true } } } },
      participants: { include: { user: { select: { id: true, role: { select: { isStaff: true } } } } } },
    },
  });
  if (!thread) throw notFound('Conversation not found.');

  if (!sender.isStaff) {
    if (thread.creatorUserId !== sender.id) throw notFound('Conversation not found.');
    if (internal) throw forbidden('Internal notes are not available to creators.');
  }

  const now = new Date();
  const message = await prisma.$transaction(async (tx) => {
    const created = await tx.message.create({ data: { threadId, senderId: sender.id, body, internal } });
    await claimAttachments(input.attachmentIds, sender.id, created.id, tx);
    await tx.threadParticipant.upsert({
      where: { threadId_userId: { threadId, userId: sender.id } },
      create: { threadId, userId: sender.id, lastReadAt: now },
      update: { lastReadAt: now },
    });
    if (!internal) {
      await tx.messageThread.update({ where: { id: threadId }, data: { lastMessageAt: now } });
    } else {
      await tx.messageThread.update({ where: { id: threadId }, data: { updatedAt: now } });
    }
    return created;
  });

  if (!sender.isStaff) {
    // Creator → staff
    const staffParticipants = thread.participants.filter((p) => p.user.role.isStaff).map((p) => p.user.id);
    const targets = new Set<string>(staffParticipants);
    if (thread.createdById) {
      const creatorOfThread = await db.user.findUnique({ where: { id: thread.createdById }, select: { role: { select: { isStaff: true } } } });
      if (creatorOfThread?.role.isStaff) targets.add(thread.createdById);
    }
    if (targets.size === 0) {
      await notifyStaffByPermission(
        'messages.send',
        {
          type: 'NEW_MESSAGE',
          title: `New message from ${thread.creatorUser.fullName}`,
          body: `Subject: ${thread.subject}`,
          link: `/staff/messages/${threadId}`,
        },
        { db },
      );
    } else {
      for (const staffId of targets) {
        await notifyUser(
          {
            userId: staffId,
            type: 'NEW_MESSAGE',
            title: `New message from ${thread.creatorUser.fullName}`,
            body: `Subject: ${thread.subject}`,
            link: `/staff/messages/${threadId}`,
            email: {
              subject: `New message from ${thread.creatorUser.fullName}: ${thread.subject}`,
              category: 'message',
              heading: `New message from ${thread.creatorUser.fullName}`,
              paragraphs: [`${thread.creatorUser.fullName} replied in the conversation “${thread.subject}”.`],
              panel: { label: 'Message preview', lines: [body ? excerpt(body) : 'Attachment(s) only'] },
              cta: { label: 'Open Conversation', url: appLink(`/staff/messages/${threadId}`) },
            },
          },
          db,
        );
      }
    }
  } else if (!internal) {
    // Staff → recipient (creator or staff member; never for internal notes).
    const recipientIsStaff = thread.creatorUser.role.isStaff;
    const linkBase = recipientIsStaff ? '/staff/messages/' : '/app/messages/';
    const targets = new Set<string>();
    if (recipientIsStaff) {
      for (const participant of thread.participants) {
        if (participant.user.role.isStaff && participant.userId !== sender.id) targets.add(participant.userId);
      }
      if (thread.createdById && thread.createdById !== sender.id) {
        const threadStarter = await db.user.findUnique({
          where: { id: thread.createdById },
          select: { role: { select: { isStaff: true } } },
        });
        if (threadStarter?.role.isStaff) targets.add(thread.createdById);
      }
    } else {
      targets.add(thread.creatorUserId);
    }
    for (const userId of targets) {
      const link = `${linkBase}${threadId}`;
      await notifyUser(
        {
          userId,
          type: 'NEW_MESSAGE',
          title: recipientIsStaff ? `New message from ${sender.fullName}: ${thread.subject}` : `New message from BackerBridge: ${thread.subject}`,
          body: excerpt(body, 160) || 'You have a new message from the BackerBridge team.',
          link,
          email: {
            subject: recipientIsStaff ? `New message from ${sender.fullName}: ${thread.subject}` : `New message from BackerBridge: ${thread.subject}`,
            category: 'message',
            heading: thread.subject,
            paragraphs: ['The BackerBridge team has sent you a new message through your account.'],
            panel: { label: 'Message preview', lines: [body ? excerpt(body) : 'Attachment(s) only'] },
            cta: { label: 'Read & Reply', url: appLink(link) },
          },
        },
        db,
      );
    }
  }

  return { id: message.id };
}

/** Creator-facing unread message count. */
export async function creatorUnreadMessageCount(userId: string, db: Db = prisma): Promise<number> {
  const threads = await db.messageThread.findMany({
    where: { creatorUserId: userId },
    select: { id: true, participants: { where: { userId }, select: { lastReadAt: true } } },
  });
  let total = 0;
  for (const t of threads) {
    const lastRead = t.participants[0]?.lastReadAt ?? EPOCH;
    total += await db.message.count({ where: { threadId: t.id, internal: false, senderId: { not: userId }, createdAt: { gt: lastRead } } });
  }
  return total;
}

/** Staff-facing unread count (creator messages not yet read by this staff member). */
export async function staffUnreadMessageCount(staffId: string, db: Db = prisma): Promise<number> {
  const threads = await db.messageThread.findMany({
    select: { id: true, participants: { where: { userId: staffId }, select: { lastReadAt: true } } },
  });
  let total = 0;
  for (const t of threads) {
    const lastRead = t.participants[0]?.lastReadAt ?? EPOCH;
    total += await db.message.count({ where: { threadId: t.id, internal: false, senderId: { not: staffId }, createdAt: { gt: lastRead } } });
  }
  return total;
}
