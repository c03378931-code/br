import { useState } from 'react';
import { Download, FileText, Image as ImageIcon } from 'lucide-react';
import { downloadDocument, errorMessage } from '../lib/api';
import { cn, formatBytes } from '../lib/format';
import { useToast } from '../lib/toast';
import { Spinner } from './ui';

export interface DocumentLike {
  id: string;
  originalName: string;
  mimeType?: string | null;
  sizeBytes?: number | null;
  category?: string;
  createdAt?: string | null;
}

/** Download button/link for a privately stored document. */
export function DocumentLink({
  doc,
  showMeta = true,
  className,
  compact,
}: {
  doc: DocumentLike;
  showMeta?: boolean;
  className?: string;
  compact?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const isImage = (doc.mimeType ?? '').startsWith('image/');
  const Icon = isImage ? ImageIcon : FileText;

  const onDownload = async () => {
    setBusy(true);
    try {
      await downloadDocument(doc.id, doc.originalName);
    } catch (err) {
      toast.error('Download failed', errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (compact) {
    return (
      <button
        type="button"
        onClick={onDownload}
        disabled={busy}
        className={cn('inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-brand-light transition-colors hover:text-white disabled:opacity-50', className)}
      >
        {busy ? <Spinner className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
        {doc.originalName}
      </button>
    );
  }

  return (
    <div className={cn('flex items-center justify-between gap-3 rounded-xl border border-line bg-surface/60 px-3.5 py-2.5', className)}>
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand-light">
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-slate-100">{doc.originalName}</p>
          {showMeta ? (
            <p className="text-[11.5px] text-muted">
              {doc.category ? `${doc.category.replace(/_/g, ' ').toLowerCase()} · ` : ''}
              {doc.sizeBytes != null ? formatBytes(doc.sizeBytes) : ''}
            </p>
          ) : null}
        </div>
      </div>
      <button type="button" onClick={onDownload} disabled={busy} className="btn btn-secondary btn-sm shrink-0" aria-label={`Download ${doc.originalName}`}>
        {busy ? <Spinner className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
        <span className="hidden sm:inline">Download</span>
      </button>
    </div>
  );
}
