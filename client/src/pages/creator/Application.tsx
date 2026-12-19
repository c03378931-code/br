import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, ArrowRight, Check, CheckCircle2, FileText, Plus, Save, Send, Trash2, UploadCloud } from 'lucide-react';
import { Alert, Button, Checkbox, EmptyState, ErrorState, Field, Input, PageHeader, PageSkeleton, Select, Textarea, YesNo } from '../../components/ui';
import { CountryMultiSelect } from '../../components/CountryMultiSelect';
import { DocumentLink } from '../../components/DocumentLink';
import { LogoMark } from '../../components/Logo';
import { ApiError, errorMessage, http, uploadFile } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { AUDIENCE_AGE_BUCKETS, AUDIENCE_AGE_LABELS, CAMPAIGN_DURATIONS, CONTENT_CATEGORIES, PARTNERSHIP_INTERESTS, PLATFORMS, PLATFORM_LABELS, POSTING_FREQUENCIES, STREAM_FIRST_PLATFORMS, countries, timezones } from '../../lib/countries';
import { cn, formatBytes, humanize } from '../../lib/format';
import { useToast } from '../../lib/toast';
import type { ApplicationData, CreatorApplicationResponse, PlatformEntry } from '../../lib/creatorTypes';
import { validateApplicationStep, validateWholeApplication } from './applicationValidation';

const TITLES = ['Personal information', 'Content platforms', 'Audience information', 'Sponsorship preferences', 'Additional information', 'Review & submit'];
const emptyPlatform = (): PlatformEntry => ({ platform: 'YOUTUBE', profileUrl: '', username: '', followers: null, avgViews: null, avgLiveViewers: null, postingFrequency: '', contentCategory: '' });
const emptyData = (): ApplicationData => ({
  personal: { legalName: '', preferredName: '', email: '', country: '', timezone: 'UTC', ageConfirmed: false, contactMethod: 'EMAIL' },
  platforms: [emptyPlatform()],
  audience: { primaryCountries: [], ageDistribution: Object.fromEntries(AUDIENCE_AGE_BUCKETS.map((b) => [b, null])), engagementRate: null, contentLanguages: [], monthlyReach: null, notes: '' },
  preferences: { partnershipTypes: [], interestedInLivestreams: null, interestedInVideoIntegrations: null, preferredDuration: '', workedWithSponsors: null, previousSponsors: '', commercialExpectations: '', excludedCategories: '' },
  additional: { motivation: '' },
  consents: { termsAccepted: false, accuracyConfirmed: false, gamblingMarketingAck: false, disclosureAck: false },
});

function numberOrNull(value: string) { return value === '' ? null : Number(value); }
function setAtPath<T extends Record<string, any>>(source: T, path: string, value: unknown): T {
  const parts = path.split('.');
  const next = structuredClone(source) as Record<string, any>;
  let node = next;
  for (const part of parts.slice(0, -1)) node = node[part];
  node[parts[parts.length - 1]] = value;
  return next as T;
}

function stepForFieldPath(path: string): number {
  const section = path.split('.')[0];
  return ({ personal: 1, platforms: 2, audience: 3, preferences: 4, additional: 5, consents: 6 } as Record<string, number>)[section] ?? 6;
}

export default function CreatorApplication() {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ['creator', 'application'], queryFn: () => http.get<CreatorApplicationResponse>('/api/creator/application') });
  const [data, setData] = useState<ApplicationData>(emptyData());
  const [step, setStep] = useState(1);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const bannerRef = useRef<HTMLDivElement | null>(null);
  const [saveTime, setSaveTime] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});
  const list = useMemo(() => countries(), []);
  const zones = useMemo(() => timezones(), []);
  const app = query.data;
  const editable = app?.editable ?? true;

  useEffect(() => {
    if (!app || loaded) return;
    const restored = app.data ?? emptyData();
    const savedStep = Math.min(6, Math.max(1, app.application?.currentStep ?? 1));
    // Never reopen a draft past an incomplete section, even if an older save skipped ahead.
    let gatedStep = 1;
    while (gatedStep < savedStep && Object.keys(validateApplicationStep(restored, gatedStep)).length === 0) gatedStep += 1;
    setData(restored);
    setStep(Math.min(savedStep, gatedStep));
    setLoaded(true);
  }, [app, loaded]);

  useEffect(() => {
    if (!loaded || !editable) return;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      setSaving(true);
      try {
        const res = await http.put<{ savedAt: string; data: ApplicationData }>('/api/creator/application/draft', { data, currentStep: step });
        setSaveTime(new Date(res.savedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
        qc.invalidateQueries({ queryKey: ['creator', 'dashboard'] });
      } catch (e) {
        // Draft autosave errors are surfaced without interrupting editing.
        setBanner(errorMessage(e, 'Draft could not be saved. Check your connection.'));
      } finally {
        setSaving(false);
      }
    }, 900);
    return () => { if (timer.current) window.clearTimeout(timer.current); };
  }, [data, step, loaded, editable, qc]);

  const patch = (path: string, value: unknown) => {
    setData((prev) => setAtPath(prev, path, value));
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next[path];
      if (path.startsWith('audience.ageDistribution.')) delete next['audience.ageDistribution'];
      return next;
    });
  };

  const setPlatform = (index: number, key: keyof PlatformEntry, value: unknown) => {
    setData((prev) => ({ ...prev, platforms: prev.platforms.map((platform, i) => i === index ? { ...platform, [key]: value } : platform) }));
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next[`platforms.${index}.${String(key)}`];
      if (key === 'avgViews' || key === 'avgLiveViewers') {
        delete next[`platforms.${index}.avgViews`];
        delete next[`platforms.${index}.avgLiveViewers`];
      }
      delete next.platforms;
      return next;
    });
  };

  const goToStep = (target: number) => {
    if (!editable || target <= step) {
      setStep(target);
      setBanner(null);
      return;
    }
    for (let section = step; section < target; section += 1) {
      const errors = validateApplicationStep(data, section);
      if (Object.keys(errors).length) {
        setFieldErrors((previous) => ({ ...previous, ...errors }));
        setStep(section);
        setBanner(`Complete this section before continuing: ${Object.values(errors)[0]}`);
        return;
      }
    }
    setBanner(null);
    setStep(target);
  };

  useEffect(() => {
    if (!banner) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    bannerRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
  }, [banner]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setFieldErrors({});
    const localErrors = validateWholeApplication(data);
    if (Object.keys(localErrors).length) {
      setFieldErrors(localErrors);
      setStep(stepForFieldPath(Object.keys(localErrors)[0]));
      setBanner('Please complete every required section before submitting.');
      return;
    }
    if (!user?.emailVerifiedAt) {
      setBanner('Verify your email address before submitting your application. Use the verification link at the top of this page.');
      return;
    }
    setSubmitting(true);
    setLaunching(true);
    window.setTimeout(() => setLaunching(false), 900);
    try {
      const result = await http.post<{ ok: boolean; reference: string; resubmission: boolean }>('/api/creator/application/submit', { data, currentStep: 6 });
      await qc.invalidateQueries({ queryKey: ['creator', 'application'] });
      await qc.invalidateQueries({ queryKey: ['creator', 'dashboard'] });
      toast.success(result.resubmission ? 'Application resubmitted' : 'Application submitted', `Reference ${result.reference}. You can track progress from your dashboard.`);
      setBanner(`Your application ${result.reference} has been submitted for review.`);
      setStep(6);
    } catch (err) {
      if (err instanceof ApiError && err.fields) {
        setFieldErrors(err.fields);
        const first = Object.keys(err.fields)[0];
        setStep(stepForFieldPath(first));
      }
      setBanner(errorMessage(err, 'Unable to submit your application.'));
    } finally {
      setSubmitting(false);
    }
  };

  const onUpload = async (file: File, category: 'ANALYTICS_SCREENSHOT' | 'SUPPORTING_DOCUMENT') => {
    try {
      await uploadFile('/api/creator/files', file, { category });
      await qc.invalidateQueries({ queryKey: ['creator', 'application'] });
      toast.success('File uploaded', file.name);
    } catch (err) {
      toast.error('Upload failed', errorMessage(err));
    }
  };

  const deleteDoc = async (id: string) => {
    try {
      await http.delete(`/api/creator/files/${encodeURIComponent(id)}`);
      await qc.invalidateQueries({ queryKey: ['creator', 'application'] });
      toast.success('File removed');
    } catch (err) { toast.error('Could not remove file', errorMessage(err)); }
  };

  if (query.isLoading) return <PageSkeleton />;
  if (query.isError || !app) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;

  const ageTotal = AUDIENCE_AGE_BUCKETS.reduce((sum, b) => sum + Number(data.audience.ageDistribution[b] ?? 0), 0);
  const visibleDocs = app.documents.filter((d) => d.category === 'ANALYTICS_SCREENSHOT' || d.category === 'SUPPORTING_DOCUMENT');

  return (
    <div>
      <PageHeader title="Sponsorship application" description="Complete each section at your own pace. Your draft saves automatically." actions={<span className="inline-flex items-center gap-1.5 text-xs text-muted"><Save className="h-3.5 w-3.5" />{saving ? 'Saving…' : saveTime ? `Saved ${saveTime}` : 'Autosave on'}</span>} />
      <div ref={bannerRef}>{banner ? <Alert tone={banner.startsWith('Your application') ? 'success' : 'danger'} className="mb-5">{banner}</Alert> : null}</div>
      {!user?.emailVerifiedAt ? <Alert tone="warning" title="Verify your email before submitting" className="mb-5">You can complete and save this application now. A verified email address is required to submit it. <Link className="font-semibold underline" to="/verify-email">Go to email verification</Link>.</Alert> : null}
      {!editable ? <Alert tone="info" title="Application submitted" className="mb-5">This application is locked while it is under review. If our team requests more information, you can update and resubmit it here.</Alert> : null}

      <div className="grid gap-6 lg:grid-cols-[250px_minmax(0,1fr)]">
        <aside className="card h-fit p-3 lg:sticky lg:top-24">
          <p className="px-3 py-2 text-[10px] font-bold tracking-[0.14em] text-muted uppercase">Application progress</p>
          <ol className="space-y-1">
            {TITLES.map((title, i) => {
              const n = i + 1; const active = step === n;
              return <li key={title}><button type="button" disabled={!editable && n !== 6} onClick={() => goToStep(n)} className={cn('flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-60', active ? 'bg-brand/15 text-white' : 'text-muted hover:bg-white/[0.04] hover:text-white')}><span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold', active ? 'border-brand bg-brand text-white' : 'border-line bg-surface')}>{n < step ? <Check className="h-3.5 w-3.5" /> : n}</span><span className="truncate">{title}</span></button></li>;
            })}
          </ol>
          <div className="mt-4 border-t border-line px-3 pt-3 text-xs leading-relaxed text-muted">Your information is private to you and authorized BackerBridge staff.</div>
        </aside>

        <form className="min-w-0" onSubmit={submit} noValidate>
          <div className="card p-5 sm:p-7">
            <div className="mb-6 flex items-start justify-between gap-4 border-b border-line pb-5">
              <div><p className="eyebrow">Section {step} of 6</p><h2 className="mt-1 text-xl font-bold text-white">{TITLES[step - 1]}</h2></div>
              <span className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs text-muted">{app.application?.reference ?? 'Draft'}</span>
            </div>

            {step === 1 ? <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Full legal name" required error={fieldErrors['personal.legalName']}><Input value={data.personal.legalName} onChange={(e) => patch('personal.legalName', e.target.value)} disabled={!editable} autoComplete="name" /></Field>
              <Field label="Preferred name" required error={fieldErrors['personal.preferredName']}><Input value={data.personal.preferredName} onChange={(e) => patch('personal.preferredName', e.target.value)} disabled={!editable} /></Field>
              <Field label="Email address" required hint="This is the verified email on your account."><Input type="email" value={app.user.email} disabled /></Field>
              <Field label="Country of residence" required><Select value={data.personal.country || app.profile.country} disabled><option value="">{list.find((c) => c.code === app.profile.country)?.name ?? app.profile.country}</option></Select></Field>
              <Field label="Time zone" required error={fieldErrors['personal.timezone']}><Select value={data.personal.timezone} onChange={(e) => patch('personal.timezone', e.target.value)} disabled={!editable}>{zones.map((z) => <option key={z}>{z}</option>)}</Select></Field>
              <Field label="Preferred contact method" required error={fieldErrors['personal.contactMethod']}><Select value={data.personal.contactMethod} onChange={(e) => patch('personal.contactMethod', e.target.value)} disabled={!editable}><option value="EMAIL">Email</option><option value="PHONE">Phone (provided separately)</option><option value="OTHER">Other</option></Select></Field>
              <div className="sm:col-span-2"><Checkbox checked={data.personal.ageConfirmed} onChange={(v) => patch('personal.ageConfirmed', v)} disabled={!editable} label="I confirm I meet the minimum age requirement for my jurisdiction and any relevant campaign." description="Age eligibility will be assessed against applicable jurisdiction and campaign requirements." error={fieldErrors['personal.ageConfirmed']} /></div>
            </div> : null}

            {step === 2 ? <div className="space-y-5">
              <div className="flex items-center justify-between gap-3"><div><h3 className="text-sm font-semibold text-white">Your content platforms</h3><p className="mt-1 text-xs text-muted">Add each public channel you would like our team to review.</p></div><Button variant="secondary" size="sm" disabled={!editable || data.platforms.length >= 10} leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setData((prev) => ({ ...prev, platforms: [...prev.platforms, emptyPlatform()] }))}>Add platform</Button></div>
              {data.platforms.map((p, i) => <div key={i} className="rounded-xl border border-line bg-surface/40 p-4 sm:p-5"><div className="mb-4 flex items-center justify-between"><h4 className="text-sm font-semibold text-slate-100">Platform {i + 1}</h4>{data.platforms.length > 1 && editable ? <button type="button" onClick={() => setData((prev) => ({ ...prev, platforms: prev.platforms.filter((_, n) => n !== i) }))} className="btn-icon text-rose-300" aria-label={`Remove platform ${i + 1}`}><Trash2 className="h-4 w-4" /></button> : null}</div><div className="grid gap-4 sm:grid-cols-2">
                <Field label="Platform" required error={fieldErrors[`platforms.${i}.platform`]}><Select value={p.platform} disabled={!editable} onChange={(e) => setPlatform(i, 'platform', e.target.value)}>{PLATFORMS.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}</Select></Field>
                <Field label="Profile or channel URL" required error={fieldErrors[`platforms.${i}.profileUrl`]}><Input type="url" placeholder="https://…" value={p.profileUrl} disabled={!editable} onChange={(e) => setPlatform(i, 'profileUrl', e.target.value)} /></Field>
                <Field label="Username / channel name" required error={fieldErrors[`platforms.${i}.username`]}><Input value={p.username} disabled={!editable} onChange={(e) => setPlatform(i, 'username', e.target.value)} /></Field>
                <Field label="Follower / subscriber count" required error={fieldErrors[`platforms.${i}.followers`]}><Input type="number" min="0" value={p.followers ?? ''} disabled={!editable} onChange={(e) => setPlatform(i, 'followers', numberOrNull(e.target.value))} /></Field>
                {STREAM_FIRST_PLATFORMS.includes(p.platform) ? <><Field label="Average live viewers (or average video views)" required error={fieldErrors[`platforms.${i}.avgLiveViewers`]} hint="Enter at least one of the two metrics."><Input type="number" min="0" value={p.avgLiveViewers ?? ''} disabled={!editable} onChange={(e) => setPlatform(i, 'avgLiveViewers', numberOrNull(e.target.value))} /></Field><Field label="Average video views" optional><Input type="number" min="0" value={p.avgViews ?? ''} disabled={!editable} onChange={(e) => setPlatform(i, 'avgViews', numberOrNull(e.target.value))} /></Field></> : <Field label="Average views per post / video" required error={fieldErrors[`platforms.${i}.avgViews`]}><Input type="number" min="0" value={p.avgViews ?? ''} disabled={!editable} onChange={(e) => setPlatform(i, 'avgViews', numberOrNull(e.target.value))} /></Field>}
                <Field label="Posting frequency" required error={fieldErrors[`platforms.${i}.postingFrequency`]}><Select value={p.postingFrequency} disabled={!editable} onChange={(e) => setPlatform(i, 'postingFrequency', e.target.value)}><option value="">Select frequency…</option>{POSTING_FREQUENCIES.map((x) => <option key={x}>{x}</option>)}</Select></Field>
                <Field label="Primary content category" required error={fieldErrors[`platforms.${i}.contentCategory`]}><Select value={p.contentCategory} disabled={!editable} onChange={(e) => setPlatform(i, 'contentCategory', e.target.value)}><option value="">Select category…</option>{CONTENT_CATEGORIES.map((x) => <option key={x}>{x}</option>)}</Select></Field>
              </div></div>)}
            </div> : null}

            {step === 3 ? <div className="space-y-6">
              <Alert tone="warning" title="Audience suitability matters">Creators whose audience does not meet applicable gambling-marketing age and jurisdiction requirements are not eligible for relevant campaigns. Audience data is reviewed by people and is not an automatic approval.</Alert>
              <Field label="Primary audience countries (up to 5)" required error={fieldErrors['audience.primaryCountries']}><CountryMultiSelect value={data.audience.primaryCountries} onChange={(v) => patch('audience.primaryCountries', v)} max={5} /></Field>
              <div><div className="mb-2 flex items-end justify-between"><div><p className="label">Audience age distribution (%)</p><p className="text-xs text-muted">Enter an estimate for each group. The total should be close to 100%.</p></div><span className={cn('text-xs font-semibold tabular-nums', ageTotal > 100 ? 'text-rose-300' : 'text-muted')}>{ageTotal}% total</span></div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{AUDIENCE_AGE_BUCKETS.map((b) => <Field key={b} label={AUDIENCE_AGE_LABELS[b]} error={fieldErrors[`audience.ageDistribution.${b}`]}><div className="relative"><Input type="number" min="0" max="100" value={data.audience.ageDistribution[b] ?? ''} disabled={!editable} onChange={(e) => patch(`audience.ageDistribution.${b}`, numberOrNull(e.target.value))} className="pr-9" /><span className="absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted">%</span></div></Field>)}</div>{ageTotal > 100 ? <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-300"><AlertCircle className="h-3.5 w-3.5" /> Percentages exceed 100%. Please review your estimates.</p> : null}</div>
              <div className="grid gap-4 sm:grid-cols-2"><Field label="Average engagement rate (%)" required><Input type="number" min="0" max="100" step="0.01" value={data.audience.engagementRate ?? ''} disabled={!editable} onChange={(e) => patch('audience.engagementRate', numberOrNull(e.target.value))} /></Field><Field label="Estimated monthly reach" required><Input type="number" min="0" value={data.audience.monthlyReach ?? ''} disabled={!editable} onChange={(e) => patch('audience.monthlyReach', numberOrNull(e.target.value))} /></Field></div>
              <Field label="Content languages" required hint="Separate multiple languages with commas."><Input value={data.audience.contentLanguages.join(', ')} disabled={!editable} onChange={(e) => patch('audience.contentLanguages', e.target.value.split(',').map((x) => x.trim()).filter(Boolean))} placeholder="English, Spanish" /></Field>
              <Field label="Audience context / analytics notes" optional><Textarea rows={3} maxLength={1000} value={data.audience.notes} disabled={!editable} onChange={(e) => patch('audience.notes', e.target.value)} placeholder="Anything useful about your audience analytics…" /></Field>
              <UploadArea title="Audience analytics screenshots" category="ANALYTICS_SCREENSHOT" docs={visibleDocs.filter((d) => d.category === 'ANALYTICS_SCREENSHOT')} disabled={!editable} onChoose={(f) => onUpload(f, 'ANALYTICS_SCREENSHOT')} onDelete={deleteDoc} inputRef={(el) => { fileInputs.current.analytics = el; }} onClick={() => fileInputs.current.analytics?.click()} />
            </div> : null}

            {step === 4 ? <div className="space-y-5">
              <Field label="What types of partnerships interest you?" required error={fieldErrors['preferences.partnershipTypes']}><div className="grid gap-2 sm:grid-cols-2">{PARTNERSHIP_INTERESTS.map((x) => <Checkbox key={x} checked={data.preferences.partnershipTypes.includes(x)} disabled={!editable} onChange={(v) => patch('preferences.partnershipTypes', v ? [...data.preferences.partnershipTypes, x] : data.preferences.partnershipTypes.filter((p) => p !== x))} label={x} />)}</div></Field>
              <div className="grid gap-5 sm:grid-cols-2"><Field label="Interested in livestream sponsorships?" required><YesNo value={data.preferences.interestedInLivestreams} error={fieldErrors['preferences.interestedInLivestreams']} onChange={(v) => patch('preferences.interestedInLivestreams', v)} /></Field><Field label="Interested in video integrations?" required><YesNo value={data.preferences.interestedInVideoIntegrations} error={fieldErrors['preferences.interestedInVideoIntegrations']} onChange={(v) => patch('preferences.interestedInVideoIntegrations', v)} /></Field><Field label="Have you previously worked with sponsors?" required><YesNo value={data.preferences.workedWithSponsors} error={fieldErrors['preferences.workedWithSponsors']} onChange={(v) => patch('preferences.workedWithSponsors', v)} /></Field><Field label="Preferred campaign duration" required error={fieldErrors['preferences.preferredDuration']}><Select value={data.preferences.preferredDuration} disabled={!editable} onChange={(e) => patch('preferences.preferredDuration', e.target.value)}><option value="">Select duration…</option>{CAMPAIGN_DURATIONS.map((x) => <option key={x}>{x}</option>)}</Select></Field></div>
              {data.preferences.workedWithSponsors ? <Field label="Previous sponsors or relevant experience" required error={fieldErrors['preferences.previousSponsors']}><Textarea rows={3} value={data.preferences.previousSponsors} disabled={!editable} onChange={(e) => patch('preferences.previousSponsors', e.target.value)} /></Field> : null}
              <Field label="Commercial expectations" required error={fieldErrors['preferences.commercialExpectations']} hint="At least 10 characters. Share any rates, goals or terms you would like our team to consider."><Textarea rows={3} maxLength={2000} value={data.preferences.commercialExpectations} disabled={!editable} onChange={(e) => patch('preferences.commercialExpectations', e.target.value)} placeholder="e.g. Fixed fee per video, long-term retainer, or performance-based terms." /></Field>
              <Field label="Brands or sponsorship categories you would exclude" optional><Textarea rows={3} maxLength={1000} value={data.preferences.excludedCategories} disabled={!editable} onChange={(e) => patch('preferences.excludedCategories', e.target.value)} /></Field>
            </div> : null}

            {step === 5 ? <div className="space-y-5">
              <Alert tone="info">Tell us what matters to you. We use this information to understand your goals and assess potential fit; it does not guarantee a sponsorship.</Alert>
              <Field label="Why would you like to work with BackerBridge?" required error={fieldErrors['additional.motivation']} hint={`${data.additional.motivation.length} characters (minimum 40).`}><Textarea rows={8} maxLength={5000} value={data.additional.motivation} disabled={!editable} onChange={(e) => patch('additional.motivation', e.target.value)} placeholder="Tell us about your goals, content and what a professional partnership would mean for you…" /></Field>
              <UploadArea title="Supporting documents (optional)" category="SUPPORTING_DOCUMENT" docs={visibleDocs.filter((d) => d.category === 'SUPPORTING_DOCUMENT')} disabled={!editable} onChoose={(f) => onUpload(f, 'SUPPORTING_DOCUMENT')} onDelete={deleteDoc} inputRef={(el) => { fileInputs.current.supporting = el; }} onClick={() => fileInputs.current.supporting?.click()} />
            </div> : null}

            {step === 6 ? <div className="space-y-5">
              <Alert tone="info" title="Review before submitting">You can go back to any section to make changes. Submitting confirms that the details are accurate to the best of your knowledge.</Alert>
              <ReviewSection title="Personal information" step={1} onEdit={setStep}><Summary label="Legal name" value={data.personal.legalName} /><Summary label="Preferred name" value={data.personal.preferredName} /><Summary label="Email" value={app.user.email} /><Summary label="Country" value={list.find((c) => c.code === app.profile.country)?.name ?? app.profile.country} /><Summary label="Time zone" value={data.personal.timezone} /></ReviewSection>
              <ReviewSection title="Content platforms" step={2} onEdit={setStep}>{data.platforms.map((p, i) => <Summary key={i} label={`${PLATFORM_LABELS[p.platform] ?? p.platform} · ${p.username}`} value={`${p.profileUrl} · ${(p.followers ?? 0).toLocaleString()} followers`} />)}</ReviewSection>
              <ReviewSection title="Audience information" step={3} onEdit={setStep}><Summary label="Audience countries" value={data.audience.primaryCountries.map((c) => list.find((x) => x.code === c)?.name ?? c).join(', ') || 'Not provided'} /><Summary label="Age distribution total" value={`${ageTotal}%`} /><Summary label="Languages" value={data.audience.contentLanguages.join(', ') || 'Not provided'} /><Summary label="Monthly reach" value={Number(data.audience.monthlyReach ?? 0).toLocaleString()} /></ReviewSection>
              <ReviewSection title="Sponsorship preferences" step={4} onEdit={setStep}><Summary label="Partnership types" value={data.preferences.partnershipTypes.join(', ') || 'Not provided'} /><Summary label="Preferred duration" value={data.preferences.preferredDuration || 'Not provided'} /><Summary label="Previous sponsorships" value={data.preferences.workedWithSponsors === null ? 'Not answered' : data.preferences.workedWithSponsors ? 'Yes' : 'No'} /></ReviewSection>
              <ReviewSection title="Additional information" step={5} onEdit={setStep}><p className="text-sm leading-relaxed whitespace-pre-wrap text-slate-200">{data.additional.motivation || 'No response provided.'}</p></ReviewSection>
              {editable ? <div className="space-y-3 rounded-xl border border-line bg-surface/50 p-4"><Checkbox checked={data.consents.termsAccepted} onChange={(v) => patch('consents.termsAccepted', v)} label={<>I agree to the <Link className="link" to="/terms-of-service" target="_blank">Terms of Service</Link> and <Link className="link" to="/privacy-policy" target="_blank">Privacy Policy</Link>.</>} error={fieldErrors['consents.termsAccepted']} /><Checkbox checked={data.consents.accuracyConfirmed} onChange={(v) => patch('consents.accuracyConfirmed', v)} label="I confirm the information in this application is accurate and complete to the best of my knowledge." error={fieldErrors['consents.accuracyConfirmed']} /><Checkbox checked={data.consents.gamblingMarketingAck} onChange={(v) => patch('consents.gamblingMarketingAck', v)} label="I understand that relevant sponsorships may involve regulated gambling marketing and are subject to strict eligibility and jurisdiction checks." error={fieldErrors['consents.gamblingMarketingAck']} /><Checkbox checked={data.consents.disclosureAck} onChange={(v) => patch('consents.disclosureAck', v)} label="I agree to clearly disclose any sponsorship and follow applicable advertising and responsible-marketing requirements." error={fieldErrors['consents.disclosureAck']} /></div> : null}
              {app.application && !editable && app.application.status !== 'ADDITIONAL_INFO_REQUIRED' ? <div className="rounded-xl border border-line bg-surface/50 p-4 text-sm text-muted">This submission is locked. Your status is <strong className="text-white">{app.application.statusLabel}</strong>.</div> : null}
            </div> : null}

            <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
              <Button variant="secondary" disabled={step === 1} onClick={() => goToStep(Math.max(1, step - 1))} leftIcon={<ArrowLeft className="h-4 w-4" />}>Previous</Button>
              <div className="relative flex gap-2">
                {launching ? <span className="submit-launch pointer-events-none absolute -top-9 right-3 z-10" aria-hidden><LogoMark className="h-7 w-7" /></span> : null}
                {step < 6 ? <Button onClick={() => goToStep(Math.min(6, step + 1))} rightIcon={<ArrowRight className="h-4 w-4" />}>Continue</Button> : editable ? <Button type="submit" loading={submitting} leftIcon={<Send className="h-4 w-4" />}>Submit application</Button> : null}
              </div>
            </div>
            {step === 6 && editable && !user?.emailVerifiedAt ? <p className="mt-3 text-right text-xs text-amber-300">Verify your email address before submitting.</p> : null}
          </div>
        </form>
      </div>
    </div>
  );
}

function Summary({ label, value }: { label: string; value: ReactNode }) { return <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-b border-line/70 py-2 last:border-0"><span className="text-xs text-muted">{label}</span><span className="max-w-[70%] text-right text-xs font-medium break-words text-slate-200">{value}</span></div>; }
function ReviewSection({ title, step, onEdit, children }: { title: string; step: number; onEdit: (n: number) => void; children: ReactNode }) { return <section className="rounded-xl border border-line bg-surface/40 p-4"><div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold text-white">{title}</h3><button type="button" onClick={() => onEdit(step)} className="text-xs font-medium text-brand-light hover:text-white">Edit</button></div>{children}</section>; }
function UploadArea({ title, category, docs, disabled, onChoose, onDelete, inputRef, onClick }: { title: string; category: string; docs: CreatorApplicationResponse['documents']; disabled: boolean; onChoose: (file: File) => void; onDelete: (id: string) => void; inputRef: (el: HTMLInputElement | null) => void; onClick: () => void }) {
  return <div><div className="mb-2 flex items-center justify-between gap-3"><div><p className="text-sm font-semibold text-white">{title}</p><p className="mt-0.5 text-xs text-muted">PNG, JPEG, WebP or PDF. Files are stored privately.</p></div><input ref={inputRef} type="file" accept=".png,.jpg,.jpeg,.webp,.pdf,image/png,image/jpeg,image/webp,application/pdf" className="hidden" disabled={disabled} onChange={(e) => { const f = e.target.files?.[0]; if (f) onChoose(f); e.currentTarget.value = ''; }} /><Button variant="secondary" size="sm" disabled={disabled} leftIcon={<UploadCloud className="h-3.5 w-3.5" />} onClick={onClick}>Upload</Button></div>{docs.length ? <ul className="space-y-2">{docs.map((d) => <li key={d.id} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-base/50 px-3 py-2"><DocumentLink doc={d} showMeta /><button type="button" disabled={disabled} onClick={() => onDelete(d.id)} className="btn-icon text-rose-300" aria-label={`Remove ${d.originalName}`}><Trash2 className="h-4 w-4" /></button></li>)}</ul> : <div className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-xs text-muted">No files uploaded yet.</div>}</div>;
}
