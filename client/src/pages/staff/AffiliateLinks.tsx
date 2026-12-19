import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link2 } from 'lucide-react';
import { Badge, Button, EmptyState, ErrorState, Field, Input, Modal, PageHeader, PageSkeleton, Select, StatusBadge, Textarea } from '../../components/ui';
import { errorMessage, http } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { useToast } from '../../lib/toast';

interface StaffLink {
  id: string;
  partnerName: string | null;
  opportunityReference: string | null;
  affiliateId: string;
  affiliateLink: string | null;
  status: string;
  reviewNote: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  creator: { fullName: string; email: string };
}

interface Paged {
  items: StaffLink[];
  total: number;
  page: number;
  pages: number;
  pageSize: number;
}

export default function StaffAffiliateLinks() {
  const [status, setStatus] = useState('PENDING');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [reviewing, setReviewing] = useState<StaffLink | null>(null);
  const [note, setNote] = useState('');
  const query = useQuery({
    queryKey: ['staff', 'casino-links', status, q, page],
    queryFn: () =>
      http.get<Paged>('/api/staff/casino-links', {
        status: status || undefined,
        q: q || undefined,
        page,
        pageSize: 20,
      }),
  });
  const qc = useQueryClient();
  const toast = useToast();
  const review = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'VERIFY' | 'REJECT' }) =>
      http.patch(`/api/staff/casino-links/${encodeURIComponent(id)}`, { action, note }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['staff', 'casino-links'] });
      setReviewing(null);
      setNote('');
      toast.success('Affiliate account reviewed');
    },
    onError: (err) => toast.error('Could not review affiliate account', errorMessage(err)),
  });

  if (query.isLoading) return <PageSkeleton />;
  if (query.isError || !query.data) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;

  return (
    <div>
      <PageHeader
        title="Affiliate accounts"
        description="Creator-submitted casino affiliate IDs. Verify each ID with the operator before trusting its reported figures. Credentials are never collected."
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
        <Input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Search affiliate ID, creator or partner…"
        />
        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          {['PENDING', 'VERIFIED', 'REJECTED'].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </Select>
      </div>

      {query.data.items.length ? (
        <div className="card overflow-hidden">
          <div className="divide-y divide-line">
            {query.data.items.map((l) => (
              <div key={l.id} className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-mono text-sm font-semibold text-white">{l.affiliateId}</p>
                    <StatusBadge status={l.status} />
                    {l.partnerName ? <Badge>{l.partnerName}</Badge> : null}
                    {l.opportunityReference ? <Badge tone="blue">{l.opportunityReference}</Badge> : null}
                  </div>
                  <p className="mt-1 truncate text-xs text-muted">
                    {l.creator.fullName} · {l.creator.email}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Submitted {formatDateTime(l.createdAt)}
                    {l.affiliateLink ? (
                      <>
                        {' · '}
                        <a className="link" href={l.affiliateLink} target="_blank" rel="noreferrer">
                          Tracking link
                        </a>
                      </>
                    ) : null}
                    {l.reviewedBy ? ` · reviewed by ${l.reviewedBy}` : ''}
                  </p>
                  {l.reviewNote ? <p className="mt-1 text-xs text-slate-300">Note: {l.reviewNote}</p> : null}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setReviewing(l);
                      setNote(l.reviewNote ?? '');
                    }}
                  >
                    Review
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <EmptyState
          icon={Link2}
          title="No affiliate accounts"
          description="Creator submissions will appear here. No sample records are generated."
        />
      )}

      <div className="mt-4 flex items-center justify-between text-xs text-muted">
        <span>
          {query.data.total} results · Page {query.data.page} of {query.data.pages}
        </span>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Previous
          </Button>
          <Button size="sm" variant="secondary" disabled={page >= query.data.pages} onClick={() => setPage((p) => p + 1)}>
            Next
          </Button>
        </div>
      </div>

      <Modal
        open={!!reviewing}
        onClose={() => setReviewing(null)}
        title="Review affiliate account"
        description={
          reviewing
            ? `${reviewing.creator.fullName} · ${reviewing.affiliateId}${reviewing.partnerName ? ` · ${reviewing.partnerName}` : ''}`
            : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setReviewing(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={review.isPending}
              onClick={() => reviewing && review.mutate({ id: reviewing.id, action: 'REJECT' })}
            >
              Reject
            </Button>
            <Button
              loading={review.isPending}
              onClick={() => reviewing && review.mutate({ id: reviewing.id, action: 'VERIFY' })}
            >
              Verify
            </Button>
          </>
        }
      >
        <Field label="Review note" hint="Visible to the creator. Explain what was checked or what needs correcting.">
          <Textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </Field>
      </Modal>
    </div>
  );
}
