import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, MessageSquareQuote, Send, Star } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { errorMessage, http } from '../lib/api';
import { formatDate } from '../lib/format';
import { useToast } from '../lib/toast';
import { Alert, Button, Checkbox, EmptyState, ErrorState, Field, Input, Modal, PageSkeleton, Textarea } from './ui';

interface PublicReview { id:string; displayName:string; rating:number; title:string; body:string; moderatedAt:string|null; }
interface ReviewState { hasEligibleExperience:boolean; canSubmit:boolean; review:{id:string;displayName:string;rating:number;title:string;body:string;status:string;createdAt:string}|null; }

export function CreatorReviews() {
  const { user, isCreator } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [consent, setConsent] = useState(false);
  const publicQuery = useQuery({
    queryKey: ['public', 'creator-reviews'],
    queryFn: () => http.get<{items:PublicReview[];total:number;averageRating:number|null}>('/api/reviews', {limit:6}),
    staleTime: 60_000,
  });
  const stateQuery = useQuery({
    queryKey: ['creator', 'review-state'],
    queryFn: () => http.get<ReviewState>('/api/creator/reviews/me'),
    enabled: !!user && isCreator,
  });
  const submit = useMutation({
    mutationFn: () => http.post('/api/creator/reviews', {displayName,rating,title,body,consentToPublish:consent}),
    onSuccess: async () => {
      await queryClient.invalidateQueries({queryKey:['creator','review-state']});
      setOpen(false); setBody(''); setTitle(''); setConsent(false); setRating(5);
      toast.success('Review submitted','Your review will appear publicly only if approved by our team.');
    },
    onError: (err) => toast.error('Review not submitted', errorMessage(err)),
  });

  const onSubmit = (e:FormEvent) => { e.preventDefault(); submit.mutate(); };
  const canSubmit = stateQuery.data?.canSubmit === true && !!user?.emailVerifiedAt;
  const reviews = publicQuery.data?.items ?? [];

  return (
    <section className="border-y border-line/70 bg-surface/50 py-20 sm:py-24" aria-labelledby="creator-reviews-title">
      <div className="container-bb">
        <div className="mx-auto max-w-2xl text-center">
          <p className="eyebrow justify-center">Creator experiences</p>
          <h2 id="creator-reviews-title" className="mt-4 text-3xl font-bold text-white sm:text-4xl">Experiences from our creator community</h2>
          <p className="mt-4 text-base leading-relaxed text-muted">Reviews are written by creators with a submitted BackerBridge application and published only after human moderation.</p>
          {publicQuery.data && publicQuery.data.total > 0 ? <p className="mt-3 inline-flex items-center gap-2 text-sm text-slate-200"><Star className="h-4 w-4 fill-amber-300 text-amber-300" aria-hidden/><strong>{publicQuery.data.averageRating?.toFixed(1)}</strong><span className="text-muted">from {publicQuery.data.total} published creator {publicQuery.data.total===1?'review':'reviews'}</span></p> : null}
        </div>

        {publicQuery.isLoading ? <div className="mt-10"><PageSkeleton/></div> : publicQuery.isError ? <div className="mx-auto mt-10 max-w-2xl"><ErrorState error={publicQuery.error} onRetry={() => void publicQuery.refetch()} /></div> : reviews.length ? (
          <div className="mt-10 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {reviews.map((review) => <article key={review.id} className="card flex h-full flex-col p-5 sm:p-6">
              <div className="flex items-center gap-1" aria-label={`${review.rating} out of 5 stars`}>
                {Array.from({length:5},(_,i)=><Star key={i} className={`h-4 w-4 ${i<review.rating?'fill-amber-300 text-amber-300':'text-slate-600'}`} aria-hidden/>)}
              </div>
              <h3 className="mt-4 text-base font-semibold text-white">{review.title}</h3>
              <blockquote className="mt-2 flex-1 text-sm leading-relaxed text-slate-300">“{review.body}”</blockquote>
              <div className="mt-5 flex items-center justify-between gap-3 border-t border-line pt-4">
                <div><p className="text-sm font-semibold text-white">{review.displayName}</p><p className="mt-0.5 text-xs text-muted">BackerBridge applicant</p></div>
                {review.moderatedAt ? <time className="text-xs text-muted" dateTime={review.moderatedAt}>{formatDate(review.moderatedAt)}</time> : null}
              </div>
            </article>)}
          </div>
        ) : (
          <div className="mx-auto mt-10 max-w-2xl"><EmptyState icon={MessageSquareQuote} title="No published reviews yet" description="We’ll show creator experiences here after a creator submits a review and our team approves it. We do not publish sample or fabricated testimonials." className="bg-card/50" /></div>
        )}

        <div className="mt-8 flex flex-col items-center justify-center gap-3 text-center">
          {!user ? <><Link to="/register" className="btn btn-secondary">Apply and share your experience</Link><p className="text-xs text-muted">Reviews are available to creators after they submit an application.</p></> : isCreator ? stateQuery.isLoading ? <Button variant="secondary" disabled>Checking review eligibility…</Button> : stateQuery.isError ? <Alert tone="danger">We couldn’t check review eligibility. Please refresh and try again.</Alert> : stateQuery.data?.canSubmit && !user?.emailVerifiedAt ? <Alert tone="warning">Verify your email address in <Link to="/app/settings" className="link">account settings</Link> before submitting a review.</Alert> : canSubmit ? <Button leftIcon={<MessageSquareQuote className="h-4 w-4"/>} onClick={() => setOpen(true)}>Share your experience</Button> : stateQuery.data?.review?.status === 'PENDING' ? <Alert tone="info">Your review is awaiting moderation. It will not be public until approved.</Alert> : stateQuery.data?.review?.status === 'APPROVED' ? <Alert tone="success"><span className="inline-flex items-center gap-2"><CheckCircle2 className="h-4 w-4"/>Your review has been published. Thank you for sharing it.</span></Alert> : <p className="text-sm text-muted">Submit an application before sharing a review.</p> : <p className="text-sm text-muted">Reviews are available to creators with a verified email and a submitted application.</p>}
        </div>
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Share your BackerBridge experience" description="Be truthful and avoid posting private details or confidential partner information. Reviews are checked by staff before publication." footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button form="creator-review-form" type="submit" loading={submit.isPending} disabled={!consent||title.trim().length<3||body.trim().length<20} leftIcon={<Send className="h-4 w-4"/>}>Submit for review</Button></>}>
        <form id="creator-review-form" onSubmit={onSubmit} className="space-y-4">
          <Field label="Display name" required hint="Use your name or creator name; do not impersonate someone else."><Input value={displayName} onChange={(e)=>setDisplayName(e.target.value)} minLength={2} maxLength={60} autoComplete="name"/></Field>
          <Field label="Your rating" required><div className="flex items-center gap-1" role="radiogroup" aria-label="Rating out of five"><span className="sr-only">Choose a rating from one to five</span>{[1,2,3,4,5].map((n)=><button key={n} type="button" role="radio" aria-checked={rating===n} aria-label={`${n} star${n===1?'':'s'}`} onClick={()=>setRating(n)} className="rounded-md p-1 text-amber-300 focus-visible:outline-2 focus-visible:outline-brand"><Star className={`h-7 w-7 ${n<=rating?'fill-amber-300':'text-slate-600'}`} aria-hidden/></button>)}</div></Field>
          <Field label="Review headline" required><Input value={title} onChange={(e)=>setTitle(e.target.value)} minLength={3} maxLength={100} placeholder="Summarize your experience"/></Field>
          <Field label="Your experience" required hint={`${body.length}/2000 characters · Minimum 20`}><Textarea rows={5} value={body} onChange={(e)=>setBody(e.target.value)} minLength={20} maxLength={2000} placeholder="Describe your own experience with the application or team…"/></Field>
          <Checkbox checked={consent} onChange={setConsent} label="I confirm this is an honest account of my own experience and consent to publication if approved by BackerBridge."/>
        </form>
      </Modal>
    </section>
  );
}
