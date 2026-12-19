import { useRef, useState } from 'react';
import { AlertTriangle, Download, Lock, Paperclip, Send, X } from 'lucide-react';
import { Alert, Button, Spinner } from './ui';
import { ApiError, downloadDocument, errorMessage, uploadFile } from '../lib/api';
import { cn, formatBytes, formatDateTime, relativeTime } from '../lib/format';
import { useToast } from '../lib/toast';

export interface MessageAttachment {
  id: string;
  originalName: string;
  mimeType?: string;
  sizeBytes?: number;
  category?: string;
  downloadUrl?: string;
}

export interface ThreadMessage {
  id: string;
  body: string;
  internal: boolean;
  createdAt: string;
  senderId: string;
  senderName: string;
  senderIsStaff: boolean;
  attachments: MessageAttachment[];
}

function AttachmentChip({ att }: { att: MessageAttachment }) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await downloadDocument(att.id, att.originalName);
        } catch (err) {
          toast.error('Download failed', errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
      className="inline-flex max-w-full cursor-pointer items-center gap-2 rounded-lg border border-line bg-base/50 px-2.5 py-1.5 text-left text-xs font-medium text-slate-200 transition-colors hover:border-brand/40 hover:text-white disabled:opacity-50"
    >
      {busy ? <Spinner className="h-3.5 w-3.5 shrink-0" /> : <Download className="h-3.5 w-3.5 shrink-0 text-brand-light" aria-hidden />}
      <span className="truncate">{att.originalName}</span>
      {att.sizeBytes ? <span className="shrink-0 text-[10.5px] text-muted">{formatBytes(att.sizeBytes)}</span> : null}
    </button>
  );
}

/** Chronological conversation view shared by creator and staff portals. */
export function ThreadMessageList({ messages, viewer }: { messages: ThreadMessage[]; viewer: 'creator' | 'staff' }) {
  if (messages.length === 0) {
    return <p className="py-8 text-center text-sm text-muted">No messages in this thread yet.</p>;
  }
  return (
    <div className="space-y-4">
      {messages.map((m) => {
        const mine = viewer === 'creator' ? !m.senderIsStaff : m.senderIsStaff && !m.internal;
        const internal = m.internal;
        return (
          <div key={m.id} className={cn('flex', mine ? 'justify-end' : 'justify-start')}>
            <div
              className={cn(
                'max-w-[88%] rounded-2xl border px-4 py-3 sm:max-w-[78%]',
                internal
                  ? 'border-amber-500/35 bg-amber-500/[0.07]'
                  : mine
                    ? 'rounded-br-md border-brand/30 bg-brand/[0.14]'
                    : 'rounded-bl-md border-line bg-surface/80',
              )}
            >
              <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px]">
                {internal ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-bold tracking-wide text-amber-200 uppercase">
                    <Lock className="h-3 w-3" aria-hidden /> Internal note — staff only
                  </span>
                ) : (
                  <span className="font-semibold text-slate-100">{m.senderName}</span>
                )}
                {!internal ? <span className="text-muted">{m.senderIsStaff ? 'BackerBridge Team' : 'Creator'}</span> : null}
                <span className="text-muted" title={formatDateTime(m.createdAt)}>
                  {relativeTime(m.createdAt)}
                </span>
              </div>
              {m.body ? <p className="text-sm leading-relaxed whitespace-pre-wrap text-slate-100">{m.body}</p> : null}
              {m.attachments.length > 0 ? (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {m.attachments.map((a) => (
                    <AttachmentChip key={a.id} att={a} />
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface PendingAttachment {
  id: string;
  name: string;
  size: number;
}

/** Reply box with optional staff-only internal mode and secure attachments. */
export function MessageComposer({
  onSend,
  uploadPath,
  deletePathBase,
  allowInternal = false,
  disabled = false,
  disabledNote,
  placeholder = 'Write a message…',
  maxAttachments = 5,
}: {
  onSend: (payload: { body: string; internal: boolean; attachmentIds: string[] }) => Promise<void>;
  uploadPath: string;
  deletePathBase?: string;
  allowInternal?: boolean;
  disabled?: boolean;
  disabledNote?: string;
  placeholder?: string;
  maxAttachments?: number;
}) {
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (attachments.length >= maxAttachments) {
      setError(`You can attach up to ${maxAttachments} files per message.`);
      return;
    }
    setUploading(true);
    try {
      const res = await uploadFile<{ document: { id: string; originalName: string; sizeBytes: number } }>(uploadPath, file, { category: 'MESSAGE_ATTACHMENT' });
      setAttachments((prev) => [...prev, { id: res.document.id, name: res.document.originalName, size: res.document.sizeBytes }]);
    } catch (err) {
      setError(errorMessage(err, 'Unable to upload the attachment.'));
      if (err instanceof ApiError && err.fields?.file) setError(err.fields.file);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const removeAttachment = async (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
    if (deletePathBase) {
      try {
        await fetch(`${deletePathBase}/${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'include' });
      } catch {
        /* best-effort cleanup of unused attachment */
      }
    }
  };

  const submit = async () => {
    if (!body.trim() && attachments.length === 0) {
      setError('Write a message or attach a file before sending.');
      return;
    }
    setError(null);
    setSending(true);
    try {
      await onSend({ body: body.trim(), internal: allowInternal && internal, attachmentIds: attachments.map((a) => a.id) });
      setBody('');
      setInternal(false);
      setAttachments([]);
    } catch (err) {
      if (err instanceof ApiError && err.fields?.body) setError(err.fields.body);
      else setError(errorMessage(err, 'Unable to send your message.'));
      toast.error('Message not sent', errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  if (disabled) {
    return (
      <div className="rounded-xl border border-line bg-surface/60 p-4 text-center text-[13px] text-muted">
        {disabledNote ?? 'Messaging is currently unavailable.'}
      </div>
    );
  }

  return (
    <div className={cn('rounded-2xl border bg-surface/60 p-3.5 transition-colors sm:p-4', internal ? 'border-amber-500/40' : 'border-line')}>
      {allowInternal ? (
        <div className="mb-3 inline-flex rounded-xl border border-line bg-base/60 p-1" role="group" aria-label="Message visibility">
          <button
            type="button"
            onClick={() => setInternal(false)}
            aria-pressed={!internal}
            className={cn('cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors', !internal ? 'bg-brand text-white' : 'text-muted hover:text-white')}
          >
            Reply to creator
          </button>
          <button
            type="button"
            onClick={() => setInternal(true)}
            aria-pressed={internal}
            className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors', internal ? 'bg-amber-500 text-slate-950' : 'text-muted hover:text-white')}
          >
            <Lock className="h-3 w-3" aria-hidden /> Internal note
          </button>
        </div>
      ) : null}

      {internal ? (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.07] px-3 py-2 text-xs text-amber-100">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> Internal notes are visible only to staff. The creator is never notified and will not see this message.
        </div>
      ) : null}

      {error ? (
        <Alert tone="danger" className="mb-3">
          {error}
        </Alert>
      ) : null}

      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={3}
        maxLength={5000}
        placeholder={internal ? 'Write an internal note for the staff team…' : placeholder}
        aria-label={internal ? 'Internal note' : 'Message'}
        className={cn('textarea min-h-[84px] border-0 bg-transparent px-1 py-1 focus:ring-0', internal && 'placeholder:text-amber-200/40')}
        disabled={sending}
      />

      {attachments.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {attachments.map((a) => (
            <span key={a.id} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-base/60 py-1 pr-1 pl-2.5 text-xs text-slate-200">
              <Paperclip className="h-3 w-3 text-muted" aria-hidden /> {a.name}
              <span className="text-[10.5px] text-muted">{formatBytes(a.size)}</span>
              <button
                type="button"
                onClick={() => removeAttachment(a.id)}
                className="cursor-pointer rounded p-0.5 text-muted hover:bg-white/10 hover:text-white"
                aria-label={`Remove ${a.name}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            className="hidden"
            accept=".png,.jpg,.jpeg,.webp,.pdf,image/png,image/jpeg,image/webp,application/pdf"
            onChange={(e) => onFile(e.target.files?.[0])}
          />
          <Button
            variant="secondary"
            size="sm"
            loading={uploading}
            disabled={attachments.length >= maxAttachments || sending}
            leftIcon={<Paperclip className="h-3.5 w-3.5" />}
            onClick={() => fileRef.current?.click()}
          >
            Attach file
          </Button>
          <span className="hidden text-[11px] text-muted sm:inline">PNG, JPEG, WebP or PDF · up to {maxAttachments} files</span>
        </div>
        <Button
          variant={internal ? 'secondary' : 'primary'}
          size="sm"
          loading={sending}
          disabled={uploading || (!body.trim() && attachments.length === 0)}
          onClick={submit}
          rightIcon={<Send className="h-3.5 w-3.5" />}
        >
          {internal ? 'Save internal note' : 'Send message'}
        </Button>
      </div>
    </div>
  );
}
