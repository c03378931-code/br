import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, Handshake, Link2, TrendingUp, Users, Wallet } from 'lucide-react';
import { Badge, Button, EmptyState, ErrorState, Field, Input, KpiCard, PageHeader, PageSkeleton, Select, StatusBadge } from '../../components/ui';
import { errorMessage, http } from '../../lib/api';
import { formatDate, formatMoney } from '../../lib/format';
import { useToast } from '../../lib/toast';

interface CurrencyTotals {
  currency: string;
  signups: number;
  firstTimeDepositors: number;
  depositsCents: number;
  wageredCents: number;
  netRevenueCents: number;
  reportCount: number;
  lastPeriodEnd: string;
}

interface PartnershipRow {
  id: string;
  reference: string;
  partnerName: string;
  stage: string;
  stageLabel: string;
  currency: string;
  signups: number;
  firstTimeDepositors: number;
  depositsCents: number;
  wageredCents: number;
  netRevenueCents: number;
  reportCount: number;
  lastPeriodEnd: string;
}

interface RecentReport {
  id: string;
  periodStart: string;
  periodEnd: string;
  source: string;
  signups: number;
  firstTimeDepositors: number;
  depositsCents: number;
  wageredCents: number;
  netRevenueCents: number;
  currency: string;
  partnerName: string;
  opportunityReference: string;
  recordedBy: string | null;
}

interface CasinoLink {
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
}

interface PartnershipOption {
  id: string;
  reference: string;
  partnerName: string;
}

interface PerformanceResponse {
  totals: CurrencyTotals[];
  partnerships: PartnershipRow[];
  recent: RecentReport[];
}

export default function CreatorPerformance() {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['creator', 'performance'],
    queryFn: () => http.get<PerformanceResponse>('/api/creator/performance'),
  });
  const linksQuery = useQuery({
    queryKey: ['creator', 'casino-links'],
    queryFn: () => http.get<{ items: CasinoLink[] }>('/api/creator/casino-links'),
  });
  const partnershipsQuery = useQuery({
    queryKey: ['creator', 'partnerships'],
    queryFn: () => http.get<{ items: PartnershipOption[] }>('/api/creator/partnerships'),
  });

  const qc = useQueryClient();
  const toast = useToast();
  const [affiliateId, setAffiliateId] = useState('');
  const [affiliateLink, setAffiliateLink] = useState('');
  const [opportunityId, setOpportunityId] = useState('');
  const createLink = useMutation({
    mutationFn: () =>
      http.post<{ link: CasinoLink }>('/api/creator/casino-links', {
        affiliateId,
        affiliateLink: affiliateLink || null,
        opportunityId: opportunityId || null,
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['creator', 'casino-links'] });
      setAffiliateId('');
      setAffiliateLink('');
      setOpportunityId('');
      toast.success('Affiliate account submitted', 'Our team will verify it with the operator before figures are matched.');
    },
    onError: (err) => toast.error('Could not submit affiliate account', errorMessage(err)),
  });
  const withdraw = useMutation({
    mutationFn: (id: string) => http.delete(`/api/creator/casino-links/${encodeURIComponent(id)}`),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['creator', 'casino-links'] });
      toast.success('Affiliate account withdrawn');
    },
    onError: (err) => toast.error('Could not withdraw affiliate account', errorMessage(err)),
  });

  if (isLoading) return <PageSkeleton />;
  if (isError || !data) return <ErrorState error={error} onRetry={() => refetch()} />;

  const hasData = data.totals.length > 0;
  const links = linksQuery.data?.items ?? [];
  const partnerships = partnershipsQuery.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Performance"
        description="Affiliate results reported by our casino partners for your partnerships."
      />

      <section className="card mb-6 overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-line p-4">
          <div>
            <h2 className="text-base font-semibold text-white">Linked casino accounts</h2>
            <p className="mt-1 text-xs text-muted">
              Add the affiliate ID from your casino affiliate account so our team can match the operator’s reports to you. Never enter your casino password.
            </p>
          </div>
          <Link2 className="h-4 w-4 shrink-0 text-muted" aria-hidden />
        </div>
        <div className="p-4">
          {linksQuery.isLoading ? (
            <p className="text-sm text-muted">Loading linked accounts…</p>
          ) : links.length ? (
            <div className="space-y-2">
              {links.map((l) => (
                <div key={l.id} className="flex flex-col gap-2 rounded-xl border border-line bg-surface/40 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-mono text-sm font-semibold text-white">{l.affiliateId}</p>
                      <StatusBadge status={l.status} />
                      {l.partnerName ? <Badge>{l.partnerName}</Badge> : null}
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      Submitted {formatDate(l.createdAt)}
                      {l.opportunityReference ? ` · ${l.opportunityReference}` : ''}
                      {l.reviewedBy ? ` · reviewed by ${l.reviewedBy}` : ''}
                    </p>
                    {l.reviewNote ? <p className="mt-1 text-xs text-slate-300">Note: {l.reviewNote}</p> : null}
                  </div>
                  {l.status !== 'VERIFIED' ? (
                    <Button size="sm" variant="secondary" loading={withdraw.isPending} onClick={() => withdraw.mutate(l.id)}>
                      Withdraw
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted">No casino accounts linked yet.</p>
          )}

          <div className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
            <Field label="Affiliate ID" required hint="Exactly as shown in your casino affiliate dashboard.">
              <Input value={affiliateId} onChange={(e) => setAffiliateId(e.target.value)} maxLength={120} placeholder="e.g. BB-ALEX-01" />
            </Field>
            <Field label="Tracking link" optional hint="Your referral or tracking URL, if you have one.">
              <Input type="url" value={affiliateLink} onChange={(e) => setAffiliateLink(e.target.value)} maxLength={500} placeholder="https://…" />
            </Field>
            <Field label="Related partnership" optional className="sm:col-span-2">
              <Select value={opportunityId} onChange={(e) => setOpportunityId(e.target.value)}>
                <option value="">Not tied to a specific partnership</option>
                {partnerships.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.partnerName} · {p.reference}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="sm:col-span-2">
              <Button
                loading={createLink.isPending}
                disabled={affiliateId.trim().length < 2}
                onClick={() => createLink.mutate()}
              >
                Submit affiliate account
              </Button>
            </div>
          </div>
        </div>
      </section>

      {!hasData ? (
        <EmptyState
          icon={BarChart3}
          title="No performance reports yet"
          description="Your signups, deposits and wagered totals will appear here once a casino operator’s affiliate report has been recorded by the BackerBridge team. We never estimate or fabricate these numbers."
        />
      ) : (
        <div className="space-y-6">
          {data.totals.map((t) => (
            <section key={t.currency}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-white">Lifetime totals · {t.currency}</h2>
                <p className="text-xs text-muted">
                  {t.reportCount} {t.reportCount === 1 ? 'report' : 'reports'} · through {formatDate(t.lastPeriodEnd)}
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <KpiCard label="Signups" value={t.signups.toLocaleString()} icon={Users} tone="blue" />
                <KpiCard label="First-time depositors" value={t.firstTimeDepositors.toLocaleString()} icon={TrendingUp} tone="green" />
                <KpiCard label="Deposits" value={formatMoney(t.depositsCents, t.currency)} icon={Wallet} tone="amber" />
                <KpiCard label="Wagered" value={formatMoney(t.wageredCents, t.currency)} icon={BarChart3} tone="violet" />
              </div>
              <div className="card mt-4 p-4 sm:flex sm:items-center sm:justify-between">
                <p className="text-sm text-muted">Net gaming revenue attributed to your audience</p>
                <p className="mt-1 font-display text-xl font-bold text-white sm:mt-0">{formatMoney(t.netRevenueCents, t.currency)}</p>
              </div>
            </section>
          ))}

          <section className="card overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-line p-4">
              <div>
                <h2 className="text-base font-semibold text-white">By partnership</h2>
                <p className="mt-1 text-xs text-muted">Totals grouped per partner and currency.</p>
              </div>
              <Handshake className="h-4 w-4 text-muted" aria-hidden />
            </div>
            <div className="divide-y divide-line">
              {data.partnerships.map((p) => (
                <div key={`${p.id}:${p.currency}`} className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-white">{p.partnerName}</p>
                      <StatusBadge status={p.stage} label={p.stageLabel} />
                      <Badge>{p.currency}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      {p.reference} · {p.reportCount} {p.reportCount === 1 ? 'report' : 'reports'} · through {formatDate(p.lastPeriodEnd)}
                    </p>
                  </div>
                  <dl className="grid shrink-0 grid-cols-2 gap-x-6 gap-y-1 text-xs text-muted sm:grid-cols-4">
                    <div><dt>Signups</dt><dd className="mt-0.5 text-sm font-semibold text-white">{p.signups.toLocaleString()}</dd></div>
                    <div><dt>Deposits</dt><dd className="mt-0.5 text-sm font-semibold text-white">{formatMoney(p.depositsCents, p.currency)}</dd></div>
                    <div><dt>Wagered</dt><dd className="mt-0.5 text-sm font-semibold text-white">{formatMoney(p.wageredCents, p.currency)}</dd></div>
                    <div><dt>Net revenue</dt><dd className="mt-0.5 text-sm font-semibold text-white">{formatMoney(p.netRevenueCents, p.currency)}</dd></div>
                  </dl>
                </div>
              ))}
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="border-b border-line p-4">
              <h2 className="text-base font-semibold text-white">Recent reports</h2>
              <p className="mt-1 text-xs text-muted">Each figure comes from a casino operator’s affiliate report and may be revised by the operator.</p>
            </div>
            <div className="divide-y divide-line">
              {data.recent.map((r) => (
                <div key={r.id} className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-white">
                      {formatDate(r.periodStart)} – {formatDate(r.periodEnd)}
                    </p>
                    <Badge>{r.currency}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {r.partnerName} · {r.opportunityReference} · {r.source}
                    {r.recordedBy ? ` · recorded by ${r.recordedBy}` : ''}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-300">
                    <span>Signups <strong className="text-white">{r.signups.toLocaleString()}</strong></span>
                    <span>FTDs <strong className="text-white">{r.firstTimeDepositors.toLocaleString()}</strong></span>
                    <span>Deposits <strong className="text-white">{formatMoney(r.depositsCents, r.currency)}</strong></span>
                    <span>Wagered <strong className="text-white">{formatMoney(r.wageredCents, r.currency)}</strong></span>
                    <span>Net revenue <strong className="text-white">{formatMoney(r.netRevenueCents, r.currency)}</strong></span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
