import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BadgeCheck,
  BarChart3,
  ClipboardCheck,
  Compass,
  FileSignature,
  Gift,
  Handshake,
  Headphones,
  MessagesSquare,
  Search,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Target,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { Reveal } from '../../components/Reveal';
import { CreatorReviews } from '../../components/CreatorReviews';

const STEPS = [
  {
    icon: ClipboardCheck,
    step: '01',
    title: 'Apply to BackerBridge',
    text: 'Create your account and complete a detailed sponsorship application covering your channels, audience and commercial preferences. Your progress saves automatically.',
  },
  {
    icon: Search,
    step: '02',
    title: 'Get Reviewed by Our Team',
    text: 'Our review team evaluates every application individually — audience suitability, content quality, platform compliance and commercial fit, not follower counts alone.',
  },
  {
    icon: Compass,
    step: '03',
    title: 'Explore Suitable Partnerships',
    text: 'If approved for consideration, we source licensed operators whose permitted markets, brand requirements and campaign types genuinely fit your audience.',
  },
  {
    icon: Handshake,
    step: '04',
    title: 'Build Your Next Opportunity',
    text: 'Review offers in your dashboard, sign structured agreements and deliver campaigns with clear milestones, disclosure requirements and dedicated support.',
  },
];

const FEATURES = [
  {
    icon: Headphones,
    title: 'Dedicated Support',
    text: 'Our team helps coordinate sponsorship discussions and partnership opportunities.',
  },
  {
    icon: UserCheck,
    title: 'Creator-Focused',
    text: 'We evaluate each application individually rather than relying solely on follower counts.',
  },
  {
    icon: FileSignature,
    title: 'Professional Partnerships',
    text: 'We work toward structured commercial agreements with appropriate verification and oversight.',
  },
  {
    icon: MessagesSquare,
    title: 'Transparent Communication',
    text: 'Creators can follow their application and sponsorship progress through their accounts.',
  },
];

const PILLARS = [
  { icon: ShieldCheck, title: 'Compliance-first sourcing', text: 'Every operator is checked for current licensing evidence and permitted jurisdictions before an opportunity is created.' },
  { icon: Target, title: 'Audience-appropriate only', text: 'Age suitability and jurisdiction rules are assessed for each campaign. Campaigns aimed at minors are never permitted.' },
  { icon: Wallet, title: 'Clear commercial terms', text: 'Compensation, commission, deliverables and payment terms are documented before agreements are signed.' },
  { icon: BarChart3, title: 'One place to track everything', text: 'Applications, offers, contracts, campaign deliverables and payments each have a clear, auditable record.' },
];

/** Abstract product preview — illustrative of the workflow only, never presented as live data. */
function HeroPreview() {
  return (
    <div className="relative mx-auto w-full max-w-[520px]" aria-hidden>
      <div className="absolute -inset-8 rounded-[36px] bg-gradient-to-tr from-brand/20 via-transparent to-accent/20 blur-2xl" />
      <div className="glass relative rounded-3xl border border-line p-4 shadow-2xl shadow-black/50 sm:p-5">
        <div className="flex items-center justify-between gap-3 border-b border-line pb-4">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand/15 text-brand-light">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <p className="text-[13px] font-semibold text-white">Partnership journey</p>
              <p className="text-[11px] text-muted">From application to campaign</p>
            </div>
          </div>
          <span className="badge border-accent/25 bg-accent/10 text-cyan-200">
            <span className="badge-dot" /> Structured
          </span>
        </div>

        <div className="relative mt-5 space-y-3">
          <div className="absolute top-8 bottom-8 left-[19px] w-px bg-gradient-to-b from-brand via-accent/60 to-emerald-400/50" />
          {[
            { icon: ClipboardCheck, title: 'Application submitted', meta: 'Audience, platforms & preferences', tone: 'text-blue-300 bg-blue-500/10 border-blue-500/25' },
            { icon: BadgeCheck, title: 'Eligibility reviewed', meta: 'Human review by our team', tone: 'text-cyan-300 bg-cyan-500/10 border-cyan-500/25' },
            { icon: Target, title: 'Matched opportunity', meta: 'Verified operator · permitted markets', tone: 'text-violet-300 bg-violet-500/10 border-violet-500/25' },
            { icon: FileSignature, title: 'Agreement & campaign', meta: 'Milestones, disclosures & payments', tone: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25' },
          ].map((item) => (
            <div key={item.title} className="relative flex items-center gap-3.5 rounded-2xl border border-line/80 bg-base/55 p-3 transition-colors hover:border-brand/30">
              <span className={`relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${item.tone}`}>
                <item.icon className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-semibold text-white">{item.title}</p>
                <p className="truncate text-xs text-muted">{item.meta}</p>
              </div>
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400/80" />
            </div>
          ))}
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-line/80 bg-base/55 p-3.5">
            <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wider text-muted uppercase">
              <Users className="h-3.5 w-3.5 text-brand-light" /> Creator side
            </div>
            <p className="mt-1.5 text-[13px] leading-snug text-slate-200">Track your application, offers and agreements.</p>
          </div>
          <div className="rounded-2xl border border-line/80 bg-base/55 p-3.5">
            <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wider text-muted uppercase">
              <ShieldCheck className="h-3.5 w-3.5 text-accent" /> Partner side
            </div>
            <p className="mt-1.5 text-[13px] leading-snug text-slate-200">Verified operators with permitted markets.</p>
          </div>
        </div>
      </div>

      <div className="glass absolute -top-5 -right-3 hidden animate-float rounded-2xl border border-line px-3.5 py-2.5 shadow-xl shadow-black/40 sm:flex sm:items-center sm:gap-2.5">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-300">
          <ShieldCheck className="h-4 w-4" />
        </span>
        <div>
          <p className="text-[11px] font-semibold text-white">Human-reviewed</p>
          <p className="text-[10px] text-muted">Every decision is assessed</p>
        </div>
      </div>
      <div className="glass absolute -bottom-5 -left-3 hidden animate-float-slow rounded-2xl border border-line px-3.5 py-2.5 shadow-xl shadow-black/40 sm:flex sm:items-center sm:gap-2.5">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent/15 text-accent">
          <BadgeCheck className="h-4 w-4" />
        </span>
        <div>
          <p className="text-[11px] font-semibold text-white">Verified partnerships</p>
          <p className="text-[10px] text-muted">Licence evidence checked</p>
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="hero-grid pointer-events-none absolute inset-0" aria-hidden />
        <div className="pointer-events-none absolute -top-48 -left-32 h-[560px] w-[560px] rounded-full bg-brand/20 blur-[130px]" aria-hidden />
        <div className="pointer-events-none absolute top-10 -right-40 h-[520px] w-[520px] rounded-full bg-accent/12 blur-[130px]" aria-hidden />

        <div className="container-bb relative grid items-center gap-14 py-16 sm:py-24 lg:grid-cols-[1.08fr_0.92fr] lg:gap-10 lg:py-28">
          <div className="animate-fade-up">
            <div className="holiday-season-badge mb-4 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[11px] font-semibold tracking-wide text-emerald-100 sm:text-xs">
              <Snowflake className="h-3.5 w-3.5 text-cyan-200" aria-hidden /> Season’s greetings from BackerBridge
              <Gift className="h-3.5 w-3.5 text-rose-200" aria-hidden />
            </div>
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-line bg-white/[0.03] py-1.5 pr-4 pl-1.5 text-[12.5px] text-slate-300">
              <span className="rounded-full bg-brand/15 px-2.5 py-0.5 text-[11px] font-semibold text-blue-200">BackerBridge</span>
              Connecting Creators With Opportunity
            </div>
            <h1 className="font-display text-[42px] leading-[1.05] font-extrabold tracking-tight text-white sm:text-[58px] lg:text-[64px]">
              Your Content.
              <br />
              <span className="gradient-text">Bigger Opportunities.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-300">
              BackerBridge connects eligible content creators with regulated gaming brands, helping turn promising channels into professional
              partnerships.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link to="/register" className="btn btn-primary btn-lg group">
                Apply for Sponsorship
                <ArrowRight className="h-4.5 w-4.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
              <Link to="/how-it-works" className="btn btn-secondary btn-lg">
                How BackerBridge Works
              </Link>
            </div>

            <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-2.5 text-[13px] text-muted">
              {[
                { icon: ShieldCheck, text: 'Compliance-first approach' },
                { icon: UserCheck, text: 'Human review of every applicant' },
                { icon: BadgeCheck, text: 'Verified operators only' },
              ].map((item) => (
                <span key={item.text} className="inline-flex items-center gap-1.5">
                  <item.icon className="h-4 w-4 text-accent" aria-hidden /> {item.text}
                </span>
              ))}
            </div>
          </div>

          <div className="animate-fade-up [animation-delay:140ms]">
            <HeroPreview />
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="relative border-y border-line/70 bg-surface/50 py-20 sm:py-24">
        <div className="container-bb">
          <Reveal className="mx-auto max-w-2xl text-center">
            <p className="eyebrow justify-center">A clear path forward</p>
            <h2 className="mt-4 text-3xl font-bold text-white sm:text-4xl">How It Works</h2>
            <p className="mt-4 text-base leading-relaxed text-muted">
              Four structured stages take you from an initial application to a professionally managed sponsorship.
            </p>
          </Reveal>

          <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step, i) => (
              <Reveal key={step.step} delay={i * 90}>
                <article className="group card relative h-full overflow-hidden p-6 transition-all duration-300 hover:-translate-y-1 hover:border-brand/40">
                  <div className="absolute top-0 right-0 h-28 w-28 translate-x-8 -translate-y-8 rounded-full bg-brand/10 blur-2xl transition-opacity group-hover:opacity-100" aria-hidden />
                  <div className="flex items-center justify-between">
                    <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-brand/25 bg-brand/10 text-brand-light transition-transform duration-300 group-hover:scale-105">
                      <step.icon className="h-5.5 w-5.5" aria-hidden />
                    </span>
                    <span className="font-display text-3xl font-extrabold text-white/[0.07] transition-colors group-hover:text-brand/20">{step.step}</span>
                  </div>
                  <h3 className="mt-6 text-[17px] font-semibold text-white">{step.title}</h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-muted">{step.text}</p>
                </article>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Why BackerBridge */}
      <section className="py-20 sm:py-24">
        <div className="container-bb">
          <Reveal className="mx-auto max-w-2xl text-center">
            <p className="eyebrow justify-center">Built for serious creators</p>
            <h2 className="mt-4 text-3xl font-bold text-white sm:text-4xl">Why BackerBridge?</h2>
            <p className="mt-4 text-base leading-relaxed text-muted">
              Sponsorship should feel like a professional partnership — not a guessing game. Here is what that looks like with us.
            </p>
          </Reveal>

          <div className="mt-14 grid gap-5 md:grid-cols-2">
            {FEATURES.map((f, i) => (
              <Reveal key={f.title} delay={i * 80}>
                <article className="card group flex h-full gap-5 p-6 transition-all duration-300 hover:border-accent/30 sm:p-7">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand/20 to-accent/10 text-brand-light ring-1 ring-brand/25 transition-transform duration-300 group-hover:scale-105">
                    <f.icon className="h-5.5 w-5.5" aria-hidden />
                  </span>
                  <div>
                    <h3 className="text-lg font-semibold text-white">{f.title}</h3>
                    <p className="mt-2 text-[15px] leading-relaxed text-muted">{f.text}</p>
                  </div>
                </article>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <CreatorReviews />

      {/* Two-sided platform */}
      <section className="relative overflow-hidden border-y border-line/70 bg-surface/50 py-20 sm:py-24">
        <div className="pointer-events-none absolute top-1/2 left-1/2 h-[420px] w-[820px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand/10 blur-[120px]" aria-hidden />
        <div className="container-bb relative">
          <div className="grid items-start gap-10 lg:grid-cols-2 lg:gap-14">
            <Reveal>
              <p className="eyebrow">For creators</p>
              <h2 className="mt-4 text-3xl font-bold text-white sm:text-4xl">Turn your audience into a lasting partnership.</h2>
              <p className="mt-4 text-[15px] leading-relaxed text-muted">
                Whether you stream, post long-form video or build communities across platforms, BackerBridge gives eligible creators a structured way to
                access regulated gaming sponsorships — with guidance at every step.
              </p>
              <ul className="mt-6 space-y-3.5">
                {[
                  'One detailed application, reviewed by real people',
                  'Offers tailored to your audience and permitted markets',
                  'Clear contracts, deliverables and payment tracking',
                  'Direct messaging with the BackerBridge team',
                ].map((t) => (
                  <li key={t} className="flex items-start gap-3 text-sm text-slate-200">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-300">
                      <BadgeCheck className="h-3.5 w-3.5" aria-hidden />
                    </span>
                    {t}
                  </li>
                ))}
              </ul>
              <Link to="/for-creators" className="btn btn-secondary mt-8 group">
                Explore For Creators
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
            </Reveal>

            <Reveal delay={120}>
              <p className="eyebrow">For partners</p>
              <h2 className="mt-4 text-3xl font-bold text-white sm:text-4xl">Reach engaged audiences through verified creators.</h2>
              <p className="mt-4 text-[15px] leading-relaxed text-muted">
                Licensed operators work with BackerBridge to identify creators whose content, audience demographics and markets align with their
                licensing footprint — with compliance documentation handled professionally.
              </p>
              <ul className="mt-6 space-y-3.5">
                {[
                  'Pre-screened creators with verified audience data',
                  'Jurisdiction-mapped opportunities backed by licence evidence',
                  'Structured contracts, campaign deliverables and reporting',
                  'A single point of coordination from outreach to completion',
                ].map((t) => (
                  <li key={t} className="flex items-start gap-3 text-sm text-slate-200">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
                      <BadgeCheck className="h-3.5 w-3.5" aria-hidden />
                    </span>
                    {t}
                  </li>
                ))}
              </ul>
              <Link to="/for-partners" className="btn btn-secondary mt-8 group">
                Explore For Partners
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
            </Reveal>
          </div>

          <div className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PILLARS.map((p, i) => (
              <Reveal key={p.title} delay={i * 70}>
                <div className="card-soft h-full p-5">
                  <p.icon className="h-5 w-5 text-accent" aria-hidden />
                  <h3 className="mt-3.5 text-[15px] font-semibold text-white">{p.title}</h3>
                  <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">{p.text}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-20 sm:py-24">
        <div className="container-bb">
          <Reveal>
            <div className="holiday-cta-panel relative overflow-hidden rounded-3xl border border-brand/25 bg-gradient-to-br from-brand/20 via-card to-accent/10 px-6 py-14 text-center shadow-2xl shadow-black/30 sm:px-12 sm:py-16">
              <div className="hero-grid pointer-events-none absolute inset-0 opacity-60" aria-hidden />
              <div className="pointer-events-none absolute -top-24 left-1/2 h-64 w-[560px] -translate-x-1/2 rounded-full bg-brand/25 blur-[90px]" aria-hidden />
              <div className="relative mx-auto max-w-2xl">
                <span className="holiday-gift-icon mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-accent/30 bg-accent/10 text-accent">
                  <Gift className="h-5.5 w-5.5" aria-hidden />
                </span>
                <h2 className="text-3xl font-bold text-white sm:text-4xl">Ready to Take Your Content Further?</h2>
                <p className="mt-4 text-base leading-relaxed text-slate-300">
                  Create your account, tell us about your channels and audience, and let our team find the right fit — professionally and compliantly.
                </p>
                <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                  <Link to="/register" className="btn btn-primary btn-lg group">
                    Start Your Application
                    <ArrowRight className="h-4.5 w-4.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </Link>
                  <Link to="/eligibility-requirements" className="btn btn-secondary btn-lg">
                    Check Eligibility Requirements
                  </Link>
                </div>
                <p className="mt-5 text-xs text-slate-400">Free to apply. Approval confirms eligibility for consideration, not a guarantee of sponsorship.</p>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
    </>
  );
}
