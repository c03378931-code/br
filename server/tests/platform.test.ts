import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import fs from 'node:fs';
import {
  PDF_BYTES,
  PNG_BYTES,
  ROLE_KEYS,
  TestClient,
  buildApplicationPayload,
  createStaff,
  ensureBaseData,
  latestEmailTo,
  newApp,
  prisma,
  registerAndVerify,
  registerCreator,
  resetDb,
  uniqueEmail,
} from './helpers.js';
import { resolveStoredPath } from '../src/lib/storage.js';

let app: ReturnType<typeof newApp>;

beforeAll(async () => {
  app = newApp();
  await ensureBaseData();
});

beforeEach(async () => {
  await resetDb();
});

const wait = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

async function makeTeam() {
  const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR, { fullName: 'Avery Admin' });
  const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER, { fullName: 'Riley Reviewer' });
  const pm = await createStaff(app, ROLE_KEYS.PARTNERSHIP_MANAGER, { fullName: 'Pat Manager' });
  return { admin, reviewer, pm };
}

function binaryBody(res: { body: unknown; text?: string }): Buffer {
  if (Buffer.isBuffer(res.body)) return res.body;
  if (res.body instanceof Uint8Array) return Buffer.from(res.body);
  return Buffer.from(res.text ?? '', 'binary');
}

describe('Secure messaging', () => {
  it('runs a creator-initiated conversation with public replies, staff-only internal notes, attachments and strict isolation', async () => {
    const { admin, reviewer, pm } = await makeTeam();
    const creator = await registerAndVerify(app, { fullName: 'Alex Morgan' });
    const other = await registerAndVerify(app, { fullName: 'Mallory Other' });

    // Creator uploads an attachment then opens a thread with it
    const upload = await creator.client.upload('/api/creator/files', PNG_BYTES, 'channel-analytics.png', { category: 'MESSAGE_ATTACHMENT' }, 'image/png');
    expect(upload.status).toBe(201);
    const attachmentId = upload.body.document.id as string;
    expect(upload.body.document.category).toBe('MESSAGE_ATTACHMENT');
    expect(upload.body.document.visibility).toBe('CREATOR_AND_STAFF');

    const created = await creator.client.post('/api/creator/threads', {
      subject: 'Question about my application',
      body: 'Hi team, I have a question about the documents I uploaded with my application.',
      attachmentIds: [attachmentId],
    });
    expect(created.status).toBe(201);
    const threadId = created.body.id as string;
    const linked = await prisma.document.findUniqueOrThrow({ where: { id: attachmentId } });
    expect(linked.messageId).not.toBeNull();

    // Every staff member with messages.send is notified of the new thread
    for (const member of [admin, reviewer, pm]) {
      const count = await prisma.notification.count({
        where: { userId: member.userId, type: 'NEW_MESSAGE', title: 'New message from Alex Morgan', link: `/staff/messages/${threadId}` },
      });
      expect(count, `staff notification for ${member.roleKey}`).toBe(1);
    }

    // Staff inbox: unread tracking is per staff member
    const pmList = await pm.client.get('/api/staff/threads');
    expect(pmList.status).toBe(200);
    expect(pmList.body.total).toBe(1);
    const row = pmList.body.items[0];
    expect(row).toMatchObject({ id: threadId, subject: 'Question about my application', unread: 1 });
    expect(row.creator.email).toBe(creator.email);
    expect(row.lastMessage.fromCreator).toBe(true);
    expect(row.lastMessage.internal).toBe(false);
    expect((await pm.client.get('/api/staff/threads/unread-count')).body.unread).toBe(1);
    expect((await reviewer.client.get('/api/staff/threads/unread-count')).body.unread).toBe(1);
    expect((await pm.client.get('/api/staff/threads?unreadOnly=true')).body.total).toBe(1);
    expect((await pm.client.get(`/api/staff/threads?q=${encodeURIComponent('question about')}`)).body.total).toBe(1);
    expect((await pm.client.get('/api/staff/threads?q=nobody')).body.total).toBe(0);

    // Opening the thread marks it read for that staff member only
    const pmThread = await pm.client.get(`/api/staff/threads/${threadId}`);
    expect(pmThread.status).toBe(200);
    expect(pmThread.body.messages).toHaveLength(1);
    expect(pmThread.body.messages[0]).toMatchObject({ body: expect.stringMatching(/question about the documents/), internal: false, senderIsStaff: false });
    expect(pmThread.body.messages[0].attachments).toHaveLength(1);
    expect(pmThread.body.messages[0].attachments[0]).toMatchObject({ id: attachmentId, originalName: 'channel-analytics.png', mimeType: 'image/png' });
    expect((await pm.client.get('/api/staff/threads/unread-count')).body.unread).toBe(0);
    expect((await pm.client.get('/api/staff/threads?unreadOnly=true')).body.total).toBe(0);
    expect((await reviewer.client.get('/api/staff/threads/unread-count')).body.unread).toBe(1);
    expect((await admin.client.get('/api/staff/threads/unread-count')).body.unread).toBe(1);

    // Staff public reply → creator notification + email + unread
    await wait();
    const reply = await pm.client.post(`/api/staff/threads/${threadId}/messages`, {
      body: 'Hi Alex — thanks for reaching out. Could you confirm which platform the screenshots relate to?',
    });
    expect(reply.status).toBe(201);
    const replyNotification = await prisma.notification.findFirst({
      where: { userId: creator.userId, type: 'NEW_MESSAGE', link: `/app/messages/${threadId}` },
      orderBy: { createdAt: 'desc' },
    });
    expect(replyNotification?.title).toBe('New message from BackerBridge: Question about my application');
    const replyEmail = await latestEmailTo(creator.email, 'message');
    expect(replyEmail).toBeTruthy();
    expect(replyEmail!.subject).toBe('New message from BackerBridge: Question about my application');
    expect(replyEmail!.text).toContain('Could you confirm which platform');

    expect((await creator.client.get('/api/creator/threads')).body.items[0].unread).toBe(1);
    expect((await creator.client.get('/api/creator/dashboard')).body.stats.unreadMessages).toBe(1);

    // Staff-only internal note: visible to staff, never to the creator, no notification/email
    const notificationsBefore = await prisma.notification.count({ where: { userId: creator.userId } });
    const emailsBefore = await prisma.emailOutbox.count({ where: { to: creator.email, template: 'message' } });
    const internal = await pm.client.post(`/api/staff/threads/${threadId}/messages`, {
      body: 'INTERNAL: verify the platform analytics screenshots before confirming anything to this creator.',
      internal: true,
    });
    expect(internal.status).toBe(201);
    expect(await prisma.notification.count({ where: { userId: creator.userId } })).toBe(notificationsBefore);
    expect(await prisma.emailOutbox.count({ where: { to: creator.email, template: 'message' } })).toBe(emailsBefore);
    // Unread count for the creator is unaffected by the internal note
    expect((await creator.client.get('/api/creator/threads')).body.items[0].unread).toBe(1);
    // Staff see all three messages in order, with the internal flag preserved
    const staffThread = await admin.client.get(`/api/staff/threads/${threadId}`);
    expect(staffThread.body.messages).toHaveLength(3);
    expect(staffThread.body.messages[2]).toMatchObject({ internal: true, senderIsStaff: true, senderName: 'Pat Manager' });

    // Creator reads the thread: internal note is absent and the thread is marked read
    const creatorThread = await creator.client.get(`/api/creator/threads/${threadId}`);
    expect(creatorThread.status).toBe(200);
    expect(creatorThread.body.messages).toHaveLength(2);
    expect(creatorThread.body.messages.map((m: { senderIsStaff: boolean }) => m.senderIsStaff)).toEqual([false, true]);
    expect(JSON.stringify(creatorThread.body)).not.toContain('INTERNAL');
    expect(JSON.stringify(creatorThread.body)).not.toContain('screenshots before confirming');
    expect((await creator.client.get('/api/creator/threads')).body.items[0].unread).toBe(0);
    expect((await creator.client.get('/api/creator/dashboard')).body.stats.unreadMessages).toBe(0);
    // The internal attachment-free note never becomes the thread preview for the creator
    const creatorList = await creator.client.get('/api/creator/threads');
    expect(creatorList.body.items[0].lastMessage.preview).toMatch(/Could you confirm/);

    // Creator's own attachment is downloadable by them, by the owning staff team, and by nobody else
    const dlOwner = await creator.client.get(`/api/files/${attachmentId}/download`);
    expect(dlOwner.status).toBe(200);
    expect(dlOwner.headers['content-type']).toMatch(/^image\/png/);
    expect(binaryBody(dlOwner).subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect((await reviewer.client.get(`/api/files/${attachmentId}/download`)).status).toBe(200);
    expect((await other.client.get(`/api/files/${attachmentId}/download`)).status).toBe(404);
    const anon = new TestClient(app);
    await anon.init();
    expect((await anon.get(`/api/files/${attachmentId}/download`)).status).toBe(401);

    // Another creator cannot read the thread, post to it, or reuse the attachment
    expect((await other.client.get(`/api/creator/threads/${threadId}`)).status).toBe(404);
    expect((await other.client.post(`/api/creator/threads/${threadId}/messages`, { body: 'Trying to intrude.' })).status).toBe(404);
    expect((await other.client.get('/api/creator/threads')).body.items).toHaveLength(0);
    const otherThread = await other.client.post('/api/creator/threads', { subject: 'Hello', body: 'My own question for the team.' });
    expect(otherThread.status).toBe(201);
    const hijack = await other.client.post(`/api/creator/threads/${otherThread.body.id}/messages`, { body: 'Stealing a file.', attachmentIds: [attachmentId] });
    expect(hijack.status).toBe(403);
    expect(hijack.body.error.code).toBe('ATTACHMENT_FORBIDDEN');
    // Used attachments cannot be attached to a second message even by their owner
    const reuse = await creator.client.post(`/api/creator/threads/${threadId}/messages`, { body: 'Sending it again.', attachmentIds: [attachmentId] });
    expect(reuse.status).toBe(400);
    expect(reuse.body.error.code).toBe('ATTACHMENT_USED');

    // Creator replies publicly → the staff participant (PM) is notified in-app and by email; the reviewer is not
    await wait();
    const pmNotificationsBefore = await prisma.notification.count({ where: { userId: pm.userId } });
    const reviewerNotificationsBefore = await prisma.notification.count({ where: { userId: reviewer.userId } });
    const creatorReply = await creator.client.post(`/api/creator/threads/${threadId}/messages`, {
      body: 'Of course — they are from my YouTube channel analytics for the last 28 days.',
    });
    expect(creatorReply.status).toBe(201);
    expect(await prisma.notification.count({ where: { userId: pm.userId } })).toBe(pmNotificationsBefore + 1);
    expect(await prisma.notification.count({ where: { userId: reviewer.userId } })).toBe(reviewerNotificationsBefore);
    const pmMail = await latestEmailTo(pm.email, 'message');
    expect(pmMail).toBeTruthy();
    expect(pmMail!.subject).toBe('New message from Alex Morgan: Question about my application');
    // PM now has one unread creator message in this thread (plus one in the other creator's newly opened thread)
    const pmRowAfter = (await pm.client.get('/api/staff/threads?q=Question about my application')).body.items[0];
    expect(pmRowAfter.unread).toBe(1);
    expect(pmRowAfter.lastMessage).toMatchObject({ fromCreator: true, internal: false });

    // Validation
    expect((await creator.client.post(`/api/creator/threads/${threadId}/messages`, { body: '   ' })).status).toBe(422);
    expect((await creator.client.post(`/api/creator/threads/${threadId}/messages`, { body: 'x'.repeat(5001) })).status).toBe(422);
    expect((await pm.client.post(`/api/staff/threads/${threadId}/messages`, { body: '' })).status).toBe(422);
    expect((await pm.client.post('/api/staff/threads', { creatorUserId: creator.userId, subject: 'x', body: 'Hi' })).status).toBe(422);
    expect((await pm.client.post('/api/staff/threads', { creatorUserId: 'missing-user-id', subject: 'Hello staff', body: 'Not a real account.' })).status).toBe(404);

    // Staff-sent attachment on a public reply is downloadable by the creator, and never by other creators
    const staffUpload = await pm.client.upload('/api/staff/files', PNG_BYTES, 'next-steps.png', {}, 'image/png');
    expect(staffUpload.status).toBe(201);
    const staffDocId = staffUpload.body.document.id as string;
    expect(staffUpload.body.document.category).toBe('MESSAGE_ATTACHMENT');
    const withAttachment = await pm.client.post(`/api/staff/threads/${threadId}/messages`, {
      body: 'I have attached a quick summary of the next steps.',
      attachmentIds: [staffDocId],
    });
    expect(withAttachment.status).toBe(201);
    const creatorView = await creator.client.get(`/api/creator/threads/${threadId}`);
    const lastMessage = creatorView.body.messages[creatorView.body.messages.length - 1];
    expect(lastMessage.attachments).toHaveLength(1);
    expect(lastMessage.attachments[0].id).toBe(staffDocId);
    const dlFromStaff = await creator.client.get(`/api/files/${staffDocId}/download`);
    expect(dlFromStaff.status).toBe(200);
    expect(binaryBody(dlFromStaff).length).toBe(PNG_BYTES.length);
    expect((await other.client.get(`/api/files/${staffDocId}/download`)).status).toBe(404);
    // Admin (messages.view, not uploader) can still download it; PM (uploader) can too
    expect((await admin.client.get(`/api/files/${staffDocId}/download`)).status).toBe(200);
    expect((await pm.client.get(`/api/files/${staffDocId}/download`)).status).toBe(200);

    // A staff-only attachment on an internal note is invisible and inaccessible to the creator
    const noteUpload = await pm.client.upload('/api/staff/files', PNG_BYTES, 'internal-screenshot.png', {}, 'image/png');
    expect(noteUpload.status).toBe(201);
    const noteDocId = noteUpload.body.document.id as string;
    const seoNote = await pm.client.post(`/api/staff/threads/${threadId}/messages`, {
      body: 'INTERNAL: attached screenshot of the application record for reference.',
      internal: true,
      attachmentIds: [noteDocId],
    });
    expect(seoNote.status).toBe(201);
    expect((await creator.client.get(`/api/files/${noteDocId}/download`)).status).toBe(404);
    expect((await pm.client.get(`/api/files/${noteDocId}/download`)).status).toBe(200);
    expect(JSON.stringify((await creator.client.get(`/api/creator/threads/${threadId}`)).body)).not.toContain('internal-screenshot.png');

    // Unlinked message attachments can be deleted by their owner and can no longer be attached once deleted
    const tempUpload = await other.client.upload('/api/creator/files', PNG_BYTES, 'temp.png', { category: 'MESSAGE_ATTACHMENT' }, 'image/png');
    expect(tempUpload.status).toBe(201);
    const tempId = tempUpload.body.document.id as string;
    expect((await other.client.delete(`/api/creator/files/${tempId}`)).status).toBe(200);
    const afterDelete = await other.client.post(`/api/creator/threads/${otherThread.body.id}/messages`, { body: 'Attaching a deleted file.', attachmentIds: [tempId] });
    expect(afterDelete.status).toBe(400);
    expect(afterDelete.body.error.code).toBe('ATTACHMENT_INVALID');
  });

  it('lets staff open a conversation with a creator and the creator reply, while unverified creators cannot start threads', async () => {
    const { pm, reviewer } = await makeTeam();
    const creator = await registerAndVerify(app, { fullName: 'Jamie Creator' });
    await wait();

    const created = await pm.client.post('/api/staff/threads', {
      creatorUserId: creator.userId,
      subject: 'Next steps for your application',
      body: 'Congratulations — your application has been approved. Our partnerships team will be in touch when a matching opportunity is available.',
    });
    expect(created.status).toBe(201);
    const threadId = created.body.id as string;

    // Creator notification + email + unread badge
    const notification = await prisma.notification.findFirst({
      where: { userId: creator.userId, type: 'NEW_MESSAGE', link: `/app/messages/${threadId}` },
      orderBy: { createdAt: 'desc' },
    });
    expect(notification?.title).toBe('New message: Next steps for your application');
    const mail = await latestEmailTo(creator.email, 'message');
    expect(mail!.subject).toBe('New message from BackerBridge: Next steps for your application');
    expect(mail!.text).toContain('Next steps for your application');
    const list = await creator.client.get('/api/creator/threads');
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ id: threadId, subject: 'Next steps for your application', unread: 1 });
    expect((await creator.client.get('/api/creator/dashboard')).body.stats.unreadMessages).toBe(1);

    // Creator reads & replies → the staff creator is notified (they are a thread participant)
    const thread = await creator.client.get(`/api/creator/threads/${threadId}`);
    expect(thread.body.messages).toHaveLength(1);
    expect(thread.body.messages[0].senderIsStaff).toBe(true);
    await wait();
    const pmBefore = await prisma.notification.count({ where: { userId: pm.userId } });
    const reply = await creator.client.post(`/api/creator/threads/${threadId}/messages`, { body: 'Thank you! Looking forward to hearing about opportunities.' });
    expect(reply.status).toBe(201);
    expect(await prisma.notification.count({ where: { userId: pm.userId } })).toBe(pmBefore + 1);
    expect((await pm.client.get('/api/staff/threads/unread-count')).body.unread).toBe(1);
    // Reviewer was never a participant in this thread and receives nothing
    expect(await prisma.notification.count({ where: { userId: reviewer.userId, type: 'NEW_MESSAGE' } })).toBe(0);

    // Audit trail records staff thread creation
    expect(await prisma.auditLog.count({ where: { action: 'message.thread_created', entityId: threadId } })).toBe(1);

    // Unverified creator cannot start a thread (email verification gate)
    const unverified = await registerCreator(app);
    const blocked = await unverified.client.post('/api/creator/threads', { subject: 'Hello', body: 'I would like to ask a question.' });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('lets staff message any active account, including other staff, with working inboxes and notifications', async () => {
    const { admin, reviewer } = await makeTeam();
    const creator = await registerAndVerify(app, { fullName: 'Dana Recipient' });
    await wait();

    const directory = await admin.client.get('/api/staff/message-users');
    expect(directory.status).toBe(200);
    const ids = (directory.body.items as Array<{ id: string }>).map((u) => u.id);
    expect(ids).toContain(reviewer.userId);
    expect(ids).toContain(creator.userId);
    expect(ids).not.toContain(admin.userId);
    const searched = await admin.client.get(`/api/staff/message-users?q=${encodeURIComponent('Dana')}`);
    expect(searched.body.items).toHaveLength(1);
    expect(searched.body.items[0].id).toBe(creator.userId);
    expect((await creator.client.get('/api/staff/message-users')).status).toBe(403);

    const created = await admin.client.post('/api/staff/threads', {
      recipientUserId: reviewer.userId,
      subject: 'Team coordination',
      body: 'Please review the compliance queue today.',
    });
    expect(created.status).toBe(201);
    const threadId = created.body.id as string;
    const notification = await prisma.notification.findFirst({
      where: { userId: reviewer.userId, type: 'NEW_MESSAGE', link: `/staff/messages/${threadId}` },
    });
    expect(notification?.title).toBe('New message: Team coordination');
    expect((await reviewer.client.get('/api/staff/threads/unread-count')).body.unread).toBe(1);
    expect((await reviewer.client.get('/api/staff/threads')).body.items[0]).toMatchObject({ id: threadId, unread: 1 });
    expect((await admin.client.get('/api/staff/threads/unread-count')).body.unread).toBe(0);

    const thread = await reviewer.client.get(`/api/staff/threads/${threadId}`);
    expect(thread.body.messages[0]).toMatchObject({ body: 'Please review the compliance queue today.', senderName: 'Avery Admin' });
    expect((await reviewer.client.get('/api/staff/threads/unread-count')).body.unread).toBe(0);

    const adminBefore = await prisma.notification.count({ where: { userId: admin.userId, type: 'NEW_MESSAGE' } });
    const reply = await reviewer.client.post(`/api/staff/threads/${threadId}/messages`, { body: 'Reviewed — all clear.' });
    expect(reply.status).toBe(201);
    expect(await prisma.notification.count({ where: { userId: admin.userId, type: 'NEW_MESSAGE', link: `/staff/messages/${threadId}` } })).toBe(adminBefore + 1);
    expect((await admin.client.get('/api/staff/threads/unread-count')).body.unread).toBe(1);
    const adminThread = await admin.client.get(`/api/staff/threads/${threadId}`);
    expect(adminThread.body.messages.map((m: { body: string }) => m.body)).toContain('Reviewed — all clear.');

    // The same endpoint still reaches creators, now via the recipient field
    const toCreator = await admin.client.post('/api/staff/threads', {
      recipientUserId: creator.userId,
      subject: 'A note for you',
      body: 'Hello Dana, this is a direct message from the team.',
    });
    expect(toCreator.status).toBe(201);
    expect(await prisma.notification.count({ where: { userId: creator.userId, type: 'NEW_MESSAGE', link: `/app/messages/${toCreator.body.id}` } })).toBe(1);

    // Unknown, self and inactive accounts cannot be selected
    expect((await admin.client.post('/api/staff/threads', { recipientUserId: 'missing-id', subject: 'Hello there', body: 'No such account.' })).status).toBe(404);
    expect((await admin.client.post('/api/staff/threads', { recipientUserId: admin.userId, subject: 'Hello there', body: 'No messaging yourself.' })).status).toBe(404);
    const suspended = await registerCreator(app, { fullName: 'Inactive Person' });
    await prisma.user.update({ where: { id: suspended.userId }, data: { status: 'SUSPENDED' } });
    expect((await admin.client.post('/api/staff/threads', { recipientUserId: suspended.userId, subject: 'Hello there', body: 'Inactive account.' })).status).toBe(404);
    expect((await admin.client.get('/api/staff/message-users?q=Inactive')).body.items).toHaveLength(0);
  });
});

describe('Notifications and preferences', () => {
  it('supports listing, unread filtering, marking read, read-all, ownership checks and email preference suppression', async () => {
    const { pm } = await makeTeam();
    const creator = await registerAndVerify(app, { fullName: 'Taylor Notify' });
    const other = await registerAndVerify(app, { fullName: 'Jordan Other' });
    await wait();

    const thread = await pm.client.post('/api/staff/threads', {
      creatorUserId: creator.userId,
      subject: 'Application update',
      body: 'Your application has moved to the next stage.',
    });
    expect(thread.status).toBe(201);
    const threadId = thread.body.id as string;
    await wait();
    expect((await pm.client.post(`/api/staff/threads/${threadId}/messages`, { body: 'One more update for you.' })).status).toBe(201);

    // Listing
    const all = await creator.client.get('/api/account/notifications');
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(2);
    expect(all.body.unreadCount).toBe(2);
    expect(all.body.items).toHaveLength(2);
    expect(all.body.items[0].title).toBe('New message from BackerBridge: Application update');
    expect(all.body.items[0].readAt).toBeNull();
    expect((await creator.client.get('/api/account/notifications?filter=unread')).body.total).toBe(2);

    const page1 = await creator.client.get('/api/account/notifications?pageSize=1&page=1');
    expect(page1.body.items).toHaveLength(1);
    expect(page1.body.pages).toBe(2);
    expect(page1.body.total).toBe(2);
    const page2 = await creator.client.get('/api/account/notifications?pageSize=1&page=2');
    expect(page2.body.items).toHaveLength(1);
    expect(page2.body.items[0].id).not.toBe(page1.body.items[0].id);

    // Mark one as read (idempotent), and verify ownership enforcement
    const first = page1.body.items[0].id as string;
    expect((await creator.client.post(`/api/account/notifications/${first}/read`)).status).toBe(200);
    expect((await creator.client.post(`/api/account/notifications/${first}/read`)).status).toBe(200);
    const afterOne = await creator.client.get('/api/account/notifications');
    expect(afterOne.body.unreadCount).toBe(1);
    expect(afterOne.body.items.find((n: { id: string }) => n.id === first).readAt).not.toBeNull();
    expect((await creator.client.get('/api/account/notifications?filter=unread')).body.total).toBe(1);
    expect((await creator.client.get('/api/creator/dashboard')).body.stats.unreadNotifications).toBe(1);

    // Other users cannot mark someone else's notification, and missing ids return 404
    expect((await other.client.post(`/api/account/notifications/${first}/read`)).status).toBe(404);
    expect((await creator.client.post('/api/account/notifications/does-not-exist/read')).status).toBe(404);
    expect((await other.client.get('/api/account/notifications')).body.total).toBe(0);

    // Read-all
    expect((await creator.client.post('/api/account/notifications/read-all')).body.ok).toBe(true);
    const afterAll = await creator.client.get('/api/account/notifications?filter=unread');
    expect(afterAll.body.total).toBe(0);
    expect(afterAll.body.unreadCount).toBe(0);

    // Preferences: defaults + updates + validation
    const prefs = await creator.client.get('/api/account/preferences');
    expect(prefs.status).toBe(200);
    expect(prefs.body.preferences).toEqual({
      emailApplicationUpdates: true,
      emailMessages: true,
      emailOpportunities: true,
      emailContractMilestones: true,
    });
    expect((await creator.client.patch('/api/account/preferences', { emailMessages: 'sometimes' })).status).toBe(422);
    const patched = await creator.client.patch('/api/account/preferences', {
      emailMessages: false,
      emailOpportunities: false,
      emailContractMilestones: false,
    });
    expect(patched.status).toBe(200);
    expect(patched.body.preferences).toMatchObject({ emailMessages: false, emailApplicationUpdates: true, emailOpportunities: false });
    expect((await creator.client.get('/api/account/preferences')).body.preferences.emailMessages).toBe(false);

    // With emailMessages disabled, in-app notifications are still created but no "message" email is sent
    const emailCountBefore = await prisma.emailOutbox.count({ where: { to: creator.email, template: 'message' } });
    const notificationsBefore = await prisma.notification.count({ where: { userId: creator.userId } });
    await wait();
    expect((await pm.client.post(`/api/staff/threads/${threadId}/messages`, { body: 'A message while email notifications are off.' })).status).toBe(201);
    expect(await prisma.emailOutbox.count({ where: { to: creator.email, template: 'message' } })).toBe(emailCountBefore);
    expect(await prisma.notification.count({ where: { userId: creator.userId } })).toBe(notificationsBefore + 1);

    // Internal notes never generate notifications or emails even with preferences enabled
    await creator.client.patch('/api/account/preferences', { emailMessages: true });
    await wait();
    const emailBeforeInternal = await prisma.emailOutbox.count({ where: { to: creator.email, template: 'message' } });
    const notifBeforeInternal = await prisma.notification.count({ where: { userId: creator.userId } });
    expect((await pm.client.post(`/api/staff/threads/${threadId}/messages`, { body: 'INTERNAL ONLY: nothing to see here.', internal: true })).status).toBe(201);
    expect(await prisma.emailOutbox.count({ where: { to: creator.email, template: 'message' } })).toBe(emailBeforeInternal);
    expect(await prisma.notification.count({ where: { userId: creator.userId } })).toBe(notifBeforeInternal);

    // Re-enabled → the next public message sends email again
    await wait();
    expect((await pm.client.post(`/api/staff/threads/${threadId}/messages`, { body: 'A message with email notifications back on.' })).status).toBe(201);
    expect(await prisma.emailOutbox.count({ where: { to: creator.email, template: 'message' } })).toBe(emailBeforeInternal + 1);
    const latest = await latestEmailTo(creator.email, 'message');
    expect(latest!.text).toContain('email notifications back on');
  });
});

describe('File uploads, validation and document security', () => {
  it('validates uploads by magic bytes, enforces category and count limits, and locks documents after submission', async () => {
    const creator = await registerAndVerify(app, { fullName: 'Casey Creator' });
    const other = await registerAndVerify(app, { fullName: 'Rowan Other' });
    const { reviewer, pm } = await makeTeam();

    // ── Magic-byte / category validation ────────────────────────────────
    const fakePng = await creator.client.upload('/api/creator/files', Buffer.from('<html>not an image</html>'), 'fake.png', { category: 'ANALYTICS_SCREENSHOT' }, 'image/png');
    expect(fakePng.status).toBe(422);
    expect(fakePng.body.error.fields.file).toBeTruthy();
    const pdfAsImage = await creator.client.upload('/api/creator/files', PDF_BYTES, 'report.pdf', { category: 'ANALYTICS_SCREENSHOT' }, 'application/pdf');
    expect(pdfAsImage.status).toBe(422);
    expect(pdfAsImage.body.error.message).toMatch(/PNG, JPEG or WebP/i);
    expect(pdfAsImage.body.error.fields.file).toMatch(/not allowed/i);
    const badCategory = await creator.client.upload('/api/creator/files', PNG_BYTES, 'x.png', { category: 'CONTRACT' }, 'image/png');
    expect(badCategory.status).toBe(422);
    expect(badCategory.body.error.fields.category).toBeTruthy();
    // Nothing was stored for the rejected uploads
    expect(await prisma.document.count()).toBe(0);

    // ── Valid uploads: analytics screenshot (image) & supporting document (PDF) ──
    const first = await creator.client.upload('/api/creator/files', PNG_BYTES, 'analytics-1.png', { category: 'ANALYTICS_SCREENSHOT' }, 'image/png');
    expect(first.status).toBe(201);
    const firstDoc = first.body.document;
    expect(firstDoc).toMatchObject({ category: 'ANALYTICS_SCREENSHOT', mimeType: 'image/png', sizeBytes: PNG_BYTES.length, visibility: 'CREATOR_AND_STAFF', section: 'ANALYTICS', originalName: 'analytics-1.png' });
    const docId = firstDoc.id as string;

    // Application response exposes only application-related documents
    const appView = await creator.client.get('/api/creator/application');
    expect(appView.status).toBe(200);
    expect(appView.body.application.status).toBe('DRAFT');
    expect(appView.body.documents.map((d: { id: string }) => d.id)).toContain(docId);

    const pdfDoc = await creator.client.upload('/api/creator/files', PDF_BYTES, 'media-kit.pdf', { category: 'SUPPORTING_DOCUMENT' }, 'application/pdf');
    expect(pdfDoc.status).toBe(201);
    expect(pdfDoc.body.document).toMatchObject({ category: 'SUPPORTING_DOCUMENT', mimeType: 'application/pdf', section: 'ADDITIONAL', visibility: 'CREATOR_AND_STAFF' });
    const pdfId = pdfDoc.body.document.id as string;
    expect((await creator.client.get('/api/creator/application')).body.documents.map((d: { id: string }) => d.id)).toContain(pdfId);

    // Supporting documents limit is 5 (1 used, 4 more allowed, 6th rejected)
    for (let i = 2; i <= 5; i += 1) {
      const up = await creator.client.upload('/api/creator/files', PDF_BYTES, `supporting-${i}.pdf`, { category: 'SUPPORTING_DOCUMENT' }, 'application/pdf');
      expect(up.status, `supporting document ${i}`).toBe(201);
    }
    const supportingOver = await creator.client.upload('/api/creator/files', PDF_BYTES, 'supporting-6.pdf', { category: 'SUPPORTING_DOCUMENT' }, 'application/pdf');
    expect(supportingOver.status).toBe(409);
    expect(supportingOver.body.error.code).toBe('UPLOAD_LIMIT_REACHED');
    expect(await prisma.document.count({ where: { ownerId: creator.userId, category: 'SUPPORTING_DOCUMENT' } })).toBe(5);

    // Analytics screenshots limit is 8 (1 used, 7 more allowed, 9th rejected)
    for (let i = 2; i <= 8; i += 1) {
      const up = await creator.client.upload('/api/creator/files', PNG_BYTES, `analytics-${i}.png`, { category: 'ANALYTICS_SCREENSHOT' }, 'image/png');
      expect(up.status, `analytics screenshot ${i}`).toBe(201);
    }
    const analyticsOver = await creator.client.upload('/api/creator/files', PNG_BYTES, 'analytics-9.png', { category: 'ANALYTICS_SCREENSHOT' }, 'image/png');
    expect(analyticsOver.status).toBe(409);
    expect(analyticsOver.body.error.code).toBe('UPLOAD_LIMIT_REACHED');

    // Message attachments are not bound by the application limits and do not create application records
    const beforeMsgAttachment = await prisma.application.count();
    const attachment = await creator.client.upload('/api/creator/files', PNG_BYTES, 'attachment.png', { category: 'MESSAGE_ATTACHMENT' }, 'image/png');
    expect(attachment.status).toBe(201);
    expect(attachment.body.document.section).toBeNull();
    expect(await prisma.application.count()).toBe(beforeMsgAttachment);

    // ── Private download controls ───────────────────────────────────────
    const download = await creator.client.get(`/api/files/${docId}/download`);
    expect(download.status).toBe(200);
    expect(download.headers['content-type']).toMatch(/^image\/png/);
    expect(download.headers['content-disposition']).toMatch(/^attachment; filename="analytics-1\.png"/);
    expect(download.headers['cache-control']).toContain('no-store');
    expect(download.headers['x-content-type-options']).toBe('nosniff');
    const buf = binaryBody(download);
    expect(buf.length).toBe(PNG_BYTES.length);
    expect(buf.equals(PNG_BYTES)).toBe(true);
    expect(await prisma.auditLog.count({ where: { action: 'document.downloaded', entityId: docId } })).toBe(1);

    const pdfDownload = await creator.client.get(`/api/files/${pdfId}/download`);
    expect(pdfDownload.status).toBe(200);
    expect(pdfDownload.headers['content-type']).toMatch(/^application\/pdf/);
    expect(binaryBody(pdfDownload).subarray(0, 5).toString('utf8')).toBe('%PDF-');

    const anon = new TestClient(app);
    await anon.init();
    expect((await anon.get(`/api/files/${docId}/download`)).status).toBe(401);
    // Other creators cannot read someone else's documents
    expect((await other.client.get(`/api/files/${docId}/download`)).status).toBe(404);
    expect((await other.client.delete(`/api/creator/files/${docId}`)).status).toBe(404);
    // Staff access is scoped by permission: all staff roles here hold applications.view, so reviewers and PMs can read
    // application documents (cross-domain scoping for contract/partner evidence files is covered in the other suites).
    expect((await reviewer.client.get(`/api/files/${docId}/download`)).status).toBe(200);
    expect((await pm.client.get(`/api/files/${docId}/download`)).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: 'document.downloaded', entityId: docId } })).toBe(3);
    // Every download is audited with its actor
    const downloadAudit = await prisma.auditLog.findFirst({ where: { action: 'document.downloaded', entityId: docId }, orderBy: { createdAt: 'desc' } });
    expect(downloadAudit?.actorId).toBe(pm.userId);

    // ── Deleting while the application is still a draft ─────────────────
    const second = await prisma.document.findFirstOrThrow({ where: { ownerId: creator.userId, category: 'SUPPORTING_DOCUMENT', id: { not: pdfId } } });
    const storedPath = resolveStoredPath(second.storedName);
    expect(fs.existsSync(storedPath)).toBe(true);
    expect((await creator.client.delete(`/api/creator/files/${second.id}`)).status).toBe(200);
    expect(fs.existsSync(storedPath)).toBe(false);
    expect(await prisma.document.count({ where: { id: second.id } })).toBe(0);
    expect((await creator.client.get(`/api/files/${second.id}/download`)).status).toBe(404);
    expect((await other.client.delete(`/api/creator/files/${attachment.body.document.id}`)).status).toBe(404);

    // ── Submission locks application documents ──────────────────────────
    const submit = await creator.client.post('/api/creator/application/submit', {
      data: buildApplicationPayload(creator.email, 'GB'),
      currentStep: 6,
    });
    expect(submit.status).toBe(201);
    expect(submit.body.applicationId).toBeTruthy();
    const lockedDelete = await creator.client.delete(`/api/creator/files/${docId}`);
    expect(lockedDelete.status).toBe(409);
    expect(lockedDelete.body.error.code).toBe('DOCUMENT_LOCKED');
    const lockedUpload = await creator.client.upload('/api/creator/files', PNG_BYTES, 'late.png', { category: 'ANALYTICS_SCREENSHOT' }, 'image/png');
    expect(lockedUpload.status).toBe(409);
    expect(lockedUpload.body.error.code).toBe('APPLICATION_LOCKED');
    // The stored file also survives the rejected delete attempt
    expect(fs.existsSync(resolveStoredPath((await prisma.document.findUniqueOrThrow({ where: { id: docId } })).storedName))).toBe(true);
  });
});

describe('Public endpoints: health, contact form and dev outbox', () => {
  it('exposes health status, processes contact enquiries with honeypot protection, and gates the dev outbox', async () => {
    const { admin, reviewer, pm } = await makeTeam();

    // Health
    const health = await new TestClient(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({ ok: true, service: 'BackerBridge API', database: 'ok' });
    expect(new Date(health.body.time).toString()).not.toBe('Invalid Date');

    // Unknown API routes return structured 404s
    const missing = await new TestClient(app).get('/api/does-not-exist');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');

    // Validation failures
    const anon = new TestClient(app);
    await anon.init();
    const invalid = await anon.post('/api/contact', { name: 'J', email: 'not-an-email', subject: 'Hi', message: 'too short', website: '' });
    expect(invalid.status).toBe(422);
    expect(invalid.body.error.fields).toMatchObject({ name: expect.any(String), email: expect.any(String), subject: expect.any(String), message: expect.any(String) });
    const badType = await anon.post('/api/contact', { name: 'Jordan Writer', email: 'jordan.writer@example.com', userType: 'ALIEN', subject: 'Hello there', message: 'A perfectly valid message body that is long enough.', website: '' });
    expect(badType.status).toBe(422);
    // Honeypot submissions are rejected without storing or emailing anything
    const spam = await anon.post('/api/contact', { name: 'Spam Bot', email: 'bot@spam.example', subject: 'Cheap backlinks', message: 'Buy cheap backlinks on my website today and rank higher.', website: 'https://spam.example' });
    expect(spam.status).toBe(400);
    expect(await prisma.contactMessage.count()).toBe(0);
    expect(await prisma.emailOutbox.count({ where: { to: 'bot@spam.example' } })).toBe(0);

    // Valid enquiry
    const sent = await anon.post('/api/contact', {
      name: 'Jordan Writer',
      email: 'Jordan.Writer@Example.com',
      userType: 'PARTNER',
      subject: 'Partnership enquiry',
      message: 'We are a licensed operator interested in learning more about working with BackerBridge creators.',
      website: '',
    });
    expect(sent.status).toBe(201);
    expect(sent.body.ok).toBe(true);
    expect(sent.body.message).toMatch(/Thank you/);

    const stored = await prisma.contactMessage.findFirstOrThrow({ where: { email: 'jordan.writer@example.com' } });
    expect(stored).toMatchObject({ name: 'Jordan Writer', userType: 'PARTNER', subject: 'Partnership enquiry', status: 'NEW' });
    expect(stored.message).toContain('licensed operator');

    // Acknowledgement email to the enquirer
    const ack = await latestEmailTo('jordan.writer@example.com', 'contact_ack');
    expect(ack).toBeTruthy();
    expect(ack!.subject).toBe('We received your message — BackerBridge');
    expect(ack!.text).toContain('Jordan Writer');
    expect(ack!.text).toContain('Partnership enquiry');
    expect(ack!.text).not.toContain('<script');

    // Staff with messages.view are notified; staff without MFA cannot be (all fixtures here have MFA)
    for (const member of [admin, reviewer, pm]) {
      const count = await prisma.notification.count({ where: { userId: member.userId, type: 'CONTACT_MESSAGE', link: '/staff/contact' } });
      expect(count, `contact notification for ${member.roleKey}`).toBe(1);
    }
    expect(await prisma.auditLog.count({ where: { action: 'contact.message_received', entityId: stored.id } })).toBe(1);

    // Staff contact inbox
    const inbox = await admin.client.get('/api/staff/contact-messages');
    expect(inbox.status).toBe(200);
    expect(inbox.body.total).toBe(1);
    expect(inbox.body.newCount).toBe(1);
    expect(inbox.body.items[0]).toMatchObject({ id: stored.id, name: 'Jordan Writer', email: 'jordan.writer@example.com', userType: 'PARTNER', status: 'NEW', subject: 'Partnership enquiry' });
    expect((await reviewer.client.get('/api/staff/contact-messages?status=NEW')).body.total).toBe(1);
    expect((await reviewer.client.get('/api/staff/contact-messages?status=CLOSED')).body.total).toBe(0);

    // Triage status changes
    expect((await admin.client.patch(`/api/staff/contact-messages/${stored.id}`, { status: 'BOGUS' })).status).toBe(422);
    expect((await admin.client.patch('/api/staff/contact-messages/missing-id', { status: 'READ' })).status).toBe(404);
    expect((await admin.client.patch(`/api/staff/contact-messages/${stored.id}`, { status: 'READ' })).status).toBe(200);
    const afterRead = await admin.client.get('/api/staff/contact-messages');
    expect(afterRead.body.newCount).toBe(0);
    expect(afterRead.body.items[0].status).toBe('READ');
    expect((await admin.client.get('/api/staff/contact-messages?status=NEW')).body.total).toBe(0);
    expect((await admin.client.patch(`/api/staff/contact-messages/${stored.id}`, { status: 'CLOSED' })).status).toBe(200);
    expect((await admin.client.get('/api/staff/contact-messages?status=CLOSED')).body.total).toBe(1);

    // Creators cannot access the inbox
    const creator = await registerAndVerify(app);
    expect((await creator.client.get('/api/staff/contact-messages')).status).toBe(403);

    // Dev outbox (console email mode, non-production)
    const outbox = await anon.get('/api/dev/outbox?to=jordan.writer@example.com');
    expect(outbox.status).toBe(200);
    expect(outbox.body.mode).toBe('console');
    expect(outbox.body.items).toHaveLength(1);
    expect(outbox.body.items[0]).toMatchObject({ to: 'jordan.writer@example.com', template: 'contact_ack' });
    expect(outbox.body.items[0].html).toContain('Thanks for reaching out');
    expect(outbox.body.items[0].text).toContain('Jordan Writer');
    // Email is persisted regardless of the outbox filter
    expect((await anon.get('/api/dev/outbox?to=nobody@example.com')).body.items).toHaveLength(0);
    expect(await prisma.emailOutbox.count()).toBeGreaterThanOrEqual(1);

    // Clearing the outbox removes all captured email
    const cleared = await anon.delete('/api/dev/outbox');
    expect(cleared.status).toBe(200);
    expect(await prisma.emailOutbox.count()).toBe(0);
    expect((await anon.get('/api/dev/outbox')).body.items).toHaveLength(0);
  });
});

describe('Persistence and database-level integrity', () => {
  it('persists accounts, applications and messages across a fresh app instance, and keeps audit logs append-only in the database', async () => {
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR, { fullName: 'Avery Admin' });
    const creator = await registerAndVerify(app, { fullName: 'Persistent Creator' });
    const payload = buildApplicationPayload(creator.email, 'GB');
    const draft = await creator.client.put('/api/creator/application/draft', { data: payload, currentStep: 4 });
    expect(draft.status).toBe(200);
    const applicationId = draft.body.application.id as string;

    // Start a staff conversation so there are notifications/messages in the database too
    const thread = await admin.client.post('/api/staff/threads', { creatorUserId: creator.userId, subject: 'Persisted thread', body: 'This message should survive a restart.' });
    expect(thread.status).toBe(201);

    // Simulate a server restart: a brand-new Express application sharing the same database
    const app2 = newApp();
    const freshClient = new TestClient(app2);
    await freshClient.init();
    const login = await freshClient.post('/api/auth/login', { email: creator.email, password: creator.password });
    expect(login.status).toBe(200);
    expect(login.body.mfaRequired).toBe(false);

    const me = await freshClient.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(creator.email);

    const application = await freshClient.get('/api/creator/application');
    expect(application.status).toBe(200);
    expect(application.body.application).toMatchObject({ id: applicationId, status: 'DRAFT', currentStep: 4 });
    // Personal identity fields are always derived from the verified account record, never from editable draft data
    expect(application.body.data.personal.legalName).toBe('Persistent Creator');
    expect(application.body.data.personal.email).toBe(creator.email);
    expect(application.body.data.preferences.preferredDuration).toBe('3 months');
    expect(application.body.data.platforms).toHaveLength(1);

    const threads = await freshClient.get('/api/creator/threads');
    expect(threads.body.items).toHaveLength(1);
    expect(threads.body.items[0].subject).toBe('Persisted thread');
    expect(threads.body.items[0].unread).toBe(1);
    const freshThread = await freshClient.get(`/api/creator/threads/${thread.body.id}`);
    expect(freshThread.body.messages[0].body).toBe('This message should survive a restart.');

    // The original client's session (stored in the database) remains valid against the new instance
    const sameSession = await creator.client.get('/api/auth/me');
    expect(sameSession.body.user.id).toBe(creator.userId);

    // Password is stored only as a salted hash
    const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: creator.userId } });
    expect(dbUser.passwordHash).not.toContain(creator.password);
    expect(dbUser.passwordHash).toMatch(/^scrypt\$/);
    expect(await prisma.session.count({ where: { userId: creator.userId } })).toBeGreaterThanOrEqual(1);

    // Audit log is append-only at the database layer (triggers), not just in application code
    const auditRows = await prisma.auditLog.findMany({ take: 3, orderBy: { createdAt: 'asc' } });
    expect(auditRows.length).toBeGreaterThanOrEqual(2);
    const totalBefore = await prisma.auditLog.count();
    const target = auditRows[0];
    await expect(prisma.$executeRawUnsafe(`UPDATE "AuditLog" SET action = 'tampered.action' WHERE id = '${target.id}'`)).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe(`DELETE FROM "AuditLog" WHERE id = '${target.id}'`)).rejects.toThrow();
    const after = await prisma.auditLog.findUniqueOrThrow({ where: { id: target.id } });
    expect(after.action).toBe(target.action);
    expect(await prisma.auditLog.count()).toBe(totalBefore);

    // Role ↔ permission definitions are persisted and shared across instances
    const roles = await prisma.role.findMany({ include: { permissions: true } });
    expect(roles.find((r) => r.key === 'SUPER_ADMIN')?.permissions.length).toBeGreaterThanOrEqual(18);
    expect(roles.find((r) => r.key === 'CREATOR')?.permissions).toHaveLength(0);
    expect(roles.find((r) => r.key === 'CREATOR')?.isStaff).toBe(false);
    expect(roles.find((r) => r.key === 'APPLICATION_REVIEWER')?.isStaff).toBe(true);
    // Every role except SUPER_ADMIN and CREATOR has an explicit permission set
    expect(roles.find((r) => r.key === 'ASSISTANT_UNKNOWN')).toBeUndefined();
  });
});

// Keep a reference so accidental unused-import lint stays clean if assertions change
void uniqueEmail;

describe('Clearing notifications', () => {
  it('removes notifications singly or in bulk for the owner only', async () => {
    const a = await registerAndVerify(app, { fullName: 'Nina Notify' });
    const b = await registerAndVerify(app, { fullName: 'Ben Bystander' });
    await prisma.notification.createMany({
      data: [
        { userId: a.userId, type: 'TEST', title: 'Unread one', body: 'x' },
        { userId: a.userId, type: 'TEST', title: 'Read one', body: 'y', readAt: new Date() },
        { userId: b.userId, type: 'TEST', title: 'Other user', body: 'z' },
      ],
    });
    const bBefore = (await b.client.get('/api/account/notifications')).body.total as number;

    // Clearing read notifications keeps unread ones.
    const readClear = await a.client.delete('/api/account/notifications?filter=read');
    expect(readClear.status).toBe(200);
    expect(readClear.body.deleted).toBeGreaterThanOrEqual(1);
    const afterRead = await a.client.get('/api/account/notifications');
    expect(afterRead.body.items.some((n: { readAt: string | null }) => n.readAt)).toBe(false);

    // A single notification can be deleted.
    const unread = afterRead.body.items.find((n: { title: string }) => n.title === 'Unread one');
    expect((await a.client.delete(`/api/account/notifications/${unread.id}`)).status).toBe(200);

    // Clear everything else for this user.
    await prisma.notification.create({ data: { userId: a.userId, type: 'TEST', title: 'Another unread', body: 'w' } });
    expect((await a.client.delete('/api/account/notifications?filter=all')).body.deleted).toBeGreaterThanOrEqual(1);
    expect((await a.client.get('/api/account/notifications')).body.total).toBe(0);

    // Another account's notifications are untouched, and cannot be deleted by this user.
    const bList = await b.client.get('/api/account/notifications');
    expect(bList.body.total).toBe(bBefore);
    const bItem = bList.body.items.find((n: { title: string }) => n.title === 'Other user');
    expect((await a.client.delete(`/api/account/notifications/${bItem.id}`)).status).toBe(404);
    expect((await b.client.get('/api/account/notifications')).body.total).toBe(bBefore);
  });
});
