import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BadgeCheck,
  CircleDollarSign,
  Compass,
  ClipboardCheck,
  FileSignature,
  Handshake,
  HeartHandshake,
  MessageSquareText,
  Megaphone,
  Rocket,
  Search,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { PageHero } from '../../components/PublicLayout';
import { Reveal } from '../../components/Reveal';

const STAGES = [
  {
    n: '01',
    icon: ClipboardCheck,
    title: 'Apply to BackerBridge',
    lead: 'Create your account and tell us about your content.',
    body: 'Complete a six-section application: personal details, every platform you publish on, audience demographics and analytics, sponsorship preferences and what you are looking for commercially. Your progress autosaves at every step, and you can submit once your email address is verified.',
    points: ['Save and return at any time before submission', 'Upload analytics screenshots as supporting evidence', 'Receive a unique application reference on submission'],
  },
  {
    n: '02',
    icon: Search,
    title: 'Get Reviewed by Our Team',
    lead: 'Every application receives individual human review.',
    body: 'Our review team assesses audience suitability, content quality, platform policy compliance and commercial fit. We use a structured scoring framework to support — never replace — human judgement. If we need more information we will ask for it directly; once reviewed, you will see the decision in your dashboard.',
    points: ['No automatic approvals or automated decisions', 'Request-for-information updates visible in your account', 'Approval confirms eligibility for consideration, not a sponsorship'],
  },
  {
    n: '03',
    icon: Compass,
    title: 'Explore Suitable Partnerships',
    lead: 'We look for operators that genuinely fit your audience.',
    body: 'When an opportunity is identified, we verify the operator’s licensing evidence, permitted jurisdictions and brand suitability before anything is shared with you. You review the proposed campaign type, compensation, deliverables and duration in your dashboard, then accept or decline the offer.',
    points: ['Only verified operators with permitted markets', 'You decide whether to accept or decline any offer', 'Private partner contacts and negotiations are never exposed'],
  },
  {
    n: '04',
    icon: Handshake,
    title: 'Build Your Next Opportunity',
    lead: 'From agreement to campaign completion, everything is tracked.',
    body: 'Once you accept an offer, our compliance team completes the required checks and prepares the sponsorship agreement. You sign electronically in your account; we record the operator’s countersignature. The campaign, deliverables and payment milestones are then managed in one place.',
    points: ['Structured agreements with clear disclosure and payment terms', 'Submit deliverables and receive review feedback', 'Messaging, notifications and a full activity history'],
  },
];

const LIFECYCLE = [
  { icon: UserCheck, label: 'Creator approved' },
  { icon: ShieldCheck, label: 'Operator verified' },
  { icon: Target2, label: 'Offer shared with you' },
  { icon: FileSignature, label: 'Agreement executed' },
  { icon: Megaphone, label: 'Campaign delivered' },
  { icon: CircleDollarSign, label: 'Commission tracked' },
];

function Target2(props: { className?: string }) {
  return <BadgeCheck {...props} />;
}

export default function HowItWorks() {
  return (
    <>
      <PageHero
        eyebrow="How BackerBridge Works"
        title={
          <>
            A structured route from <span className="gradient-text">content to partnership.</span>
          </>
        }
        description="BackerBridge sits between eligible creators and licensed online casino operators. We handle sourcing, verification, negotiation coordination, agreements and campaign oversight — so both sides can focus on a professional partnership."
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <Link to="/register" className="btn btn-primary group">
            Apply for Sponsorship <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
          <Link to="/eligibility-requirements" className="btn btn-secondary">
            Eligibility Requirements
          </Link>
        </div>
      </PageHero>

      <section className="py-20">
        <div className="container-bb space-y-6">
          {STAGES.map((s, i) => (
            <Reveal key={s.n} delay={i * 60}>
              <article className="card grid gap-6 p-6 sm:p-8 lg:grid-cols-[auto_1fr_1fr] lg:gap-10">
                <div className="flex items-center gap-4 lg:flex-col lg:items-start">
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-brand/25 bg-brand/10 text-brand-light">
                    <s.icon className="h-6 w-6" aria-hidden />
                  </span>
                  <span className="font-display text-4xl font-extrabold text-white/10">{s.n}</span>
                </div>
                <div>
                  <h2 className="text-xl font-bold text-white sm:text-2xl">{s.title}</h2>
                  <p className="mt-1.5 text-[15px] font-medium text-accent">{s.lead}</p>
                </div>
                <div>
                  <p className="text-[15px] leading-relaxed text-muted">{s.body}</p>
                  <ul className="mt-4 space-y-2">
                    {s.points.map((p) => (
                      <li key={p} className="flex items-start gap-2.5 text-sm text-slate-200">
                        <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-light" aria-hidden /> {p}
                      </li>
                    ))}
                  </ul>
                </div>
              </article>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="border-y border-line/70 bg-surface/50 py-20">
        <div className="container-bb">
          <Reveal className="mx-auto max-w-2xl text-center">
            <p className="eyebrow justify-center">Inside the platform</p>
            <h2 className="mt-4 text-3xl font-bold text-white">What a live partnership journey includes</h2>
            <p className="mt-4 text-[15px] leading-relaxed text-muted">
              Each opportunity moves through clearly defined stages. Every stage change is recorded with a timestamp and the responsible staff member, and
              compliance gates prevent progression while requirements remain unresolved.
            </p>
          </Reveal>
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {LIFECYCLE.map((l, i) => (
              <Reveal key={l.label} delay={i * 60}>
                <div className="card-soft flex items-center gap-3.5 p-4.5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand-light">
                    <l.icon className="h-4.5 w-4.5" aria-hidden />
                  </span>
                  <span className="text-sm font-medium text-slate-100">{l.label}</span>
                </div>
              </Reveal>
            ))}
          </div>

          <Reveal className="mt-12">
            <div className="card grid gap-6 p-6 sm:p-8 lg:grid-cols-3">
              <div>
                <HeartHandshake className="h-5 w-5 text-accent" aria-hidden />
                <h3 className="mt-3 text-base font-semibold text-white">Human oversight at every gate</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  Compliance approval requires an authorized reviewer to confirm disclosure, responsible gambling, platform rules and jurisdiction checks
                  with written notes before an agreement can be drafted.
                </p>
              </div>
              <div>
                <MessageSquareText className="h-5 w-5 text-accent" aria-hidden />
                <h3 className="mt-3 text-base font-semibold text-white">One communication record</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  Creators and staff exchange messages in secure threads inside the platform. Internal staff notes and discussions stay completely separate
                  and are never visible to creators.
                </p>
              </div>
              <div>
                <Rocket className="h-5 w-5 text-accent" aria-hidden />
                <h3 className="mt-3 text-base font-semibold text-white">Ready when you are</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  Applications are free and take around 15–20 minutes with your analytics to hand. You can save your progress and return whenever you like.
                </p>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="py-20">
        <div className="container-bb text-center">
          <h2 className="text-3xl font-bold text-white">Ready to begin?</h2>
          <p className="mx-auto mt-3 max-w-xl text-[15px] text-muted">
            Check that you meet the eligibility requirements, then start your application in a few minutes.
          </p>
          <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link to="/register" className="btn btn-primary btn-lg group">
              Apply for Sponsorship <ArrowRight className="h-4.5 w-4.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link to="/faq" className="btn btn-secondary btn-lg">
              Read the FAQ
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
