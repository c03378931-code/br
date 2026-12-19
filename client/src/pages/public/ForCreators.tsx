import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Compass,
  FileSignature,
  Layers,
  MessageSquareText,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { PageHero } from '../../components/PublicLayout';
import { Reveal } from '../../components/Reveal';

const BENEFITS = [
  {
    icon: Compass,
    title: 'Opportunities matched to your audience',
    text: 'We look at where your audience is, how old they are and what they engage with — not just raw follower numbers. Offers are only shared when the operator’s permitted markets cover your audience.',
  },
  {
    icon: ShieldCheck,
    title: 'Verified operators only',
    text: 'Before an opportunity reaches you, we record current licensing evidence, permitted jurisdictions and expiry dates. If a verification lapses, the opportunity is blocked automatically.',
  },
  {
    icon: FileSignature,
    title: 'Clear, structured agreements',
    text: 'Compensation, payment terms, disclosure obligations and campaign deliverables are documented before you sign. You can review the full agreement in your account.',
  },
  {
    icon: MessageSquareText,
    title: 'Direct line to our team',
    text: 'Send secure messages with attachments, receive notifications when something needs your attention and follow every step from your dashboard.',
  },
  {
    icon: Layers,
    title: 'Multiple platforms welcome',
    text: 'YouTube, Twitch, Kick, TikTok, Instagram, X and other platforms can all be included in your application so we see the full picture of your content.',
  },
  {
    icon: Wallet,
    title: 'Transparent payment tracking',
    text: 'Your partnership page shows deliverables, review feedback and campaign status. Commission arrangements are disclosed clearly in your agreement.',
  },
];

const CHECKLIST = [
  'You are at least 18 years old (or 21 where required for the relevant market or platform)',
  'You create original content on one or more supported platforms',
  'Your audience is predominantly adult and located in jurisdictions we can support',
  'Your content complies with platform rules on gambling-related promotion',
  'You can provide accurate audience analytics and are willing to verify them',
  'You are ready to follow disclosure and responsible marketing requirements',
];

const STEPS = [
  { icon: BarChart3, title: 'Prepare your analytics', text: 'Have audience geography, age distribution and engagement figures to hand for each platform you want considered.' },
  { icon: Sparkles, title: 'Complete the application', text: 'Six guided sections with autosave. Most creators take 15–20 minutes.' },
  { icon: MessageSquareText, title: 'Talk to our team', text: 'Reply to messages in your account if we need anything else while reviewing.' },
  { icon: ArrowRight, title: 'Review offers and sign', text: 'When a suitable opportunity is ready, review the terms and accept or decline. You are always in control.' },
];

export default function ForCreators() {
  return (
    <>
      <PageHero
        eyebrow="For Creators"
        title={
          <>
            Professional sponsorships, <span className="gradient-text">built around your audience.</span>
          </>
        }
        description="BackerBridge helps eligible creators access regulated gaming sponsorships without the guesswork. We bring structure, compliance checks and dedicated coordination — so you can make an informed decision about every opportunity."
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <Link to="/register" className="btn btn-primary btn-lg group">
            Start Your Application <ArrowRight className="h-4.5 w-4.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
          <Link to="/eligibility-requirements" className="btn btn-secondary btn-lg">
            Check Eligibility Requirements
          </Link>
        </div>
      </PageHero>

      <section className="py-20">
        <div className="container-bb">
          <Reveal className="mx-auto max-w-2xl text-center">
            <p className="eyebrow justify-center">What you get</p>
            <h2 className="mt-4 text-3xl font-bold text-white sm:text-4xl">More than a sponsorship introduction</h2>
            <p className="mt-4 text-[15px] leading-relaxed text-muted">
              BackerBridge manages the complexity around regulated sponsorship so you can focus on making great content.
            </p>
          </Reveal>
          <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {BENEFITS.map((b, i) => (
              <Reveal key={b.title} delay={i * 60}>
                <article className="card h-full p-6 transition-all duration-300 hover:-translate-y-0.5 hover:border-brand/40">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand/10 text-brand-light ring-1 ring-brand/20">
                    <b.icon className="h-5 w-5" aria-hidden />
                  </span>
                  <h3 className="mt-5 text-[17px] font-semibold text-white">{b.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{b.text}</p>
                </article>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="border-y border-line/70 bg-surface/50 py-20">
        <div className="container-bb grid gap-12 lg:grid-cols-[1fr_1.05fr] lg:items-start">
          <Reveal>
            <p className="eyebrow">Before you apply</p>
            <h2 className="mt-4 text-3xl font-bold text-white sm:text-4xl">Do you meet the requirements?</h2>
            <p className="mt-4 text-[15px] leading-relaxed text-muted">
              We want every applicant to have a realistic understanding of eligibility before investing time in an application. You should broadly meet all of
              the following:
            </p>
            <ul className="mt-6 space-y-3">
              {CHECKLIST.map((c) => (
                <li key={c} className="flex items-start gap-3 text-sm leading-relaxed text-slate-200">
                  <CheckCircle2 className="mt-0.5 h-4.5 w-4.5 shrink-0 text-accent" aria-hidden /> {c}
                </li>
              ))}
            </ul>
            <p className="mt-6 rounded-xl border border-line bg-card/60 p-4 text-[13px] leading-relaxed text-muted">
              Meeting these criteria does not guarantee approval or a sponsorship. Approval confirms eligibility for consideration, and every opportunity
              depends on a verified operator being active in your audience’s jurisdictions.
            </p>
          </Reveal>

          <Reveal delay={120}>
            <div className="card p-6 sm:p-7">
              <h3 className="text-lg font-semibold text-white">Your application, step by step</h3>
              <div className="mt-6 space-y-0">
                {STEPS.map((s, i) => (
                  <div key={s.title} className="relative flex gap-4 pb-6 last:pb-0">
                    {i < STEPS.length - 1 ? <span className="absolute top-10 left-[19px] h-[calc(100%-32px)] w-px bg-line" aria-hidden /> : null}
                    <span className="relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brand/25 bg-brand/10 text-brand-light">
                      <s.icon className="h-4.5 w-4.5" aria-hidden />
                    </span>
                    <div className="pt-0.5">
                      <h4 className="text-[15px] font-semibold text-white">
                        <span className="mr-2 text-xs font-bold text-accent">STEP {i + 1}</span>
                        {s.title}
                      </h4>
                      <p className="mt-1 text-sm leading-relaxed text-muted">{s.text}</p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-6 rounded-xl border border-accent/20 bg-accent/[0.05] p-4 text-[13px] leading-relaxed text-slate-300">
                <strong className="font-semibold text-cyan-200">What we will never do:</strong> we never share your personal contact details with operators
                without your knowledge, and internal staff notes or commercial negotiations are never visible in your account.
              </div>
              <Link to="/register" className="btn btn-primary mt-6 w-full">
                Begin Your Application
              </Link>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="py-20">
        <div className="container-bb">
          <div className="relative overflow-hidden rounded-3xl border border-brand/25 bg-gradient-to-br from-brand/20 via-card to-accent/10 p-8 text-center sm:p-12">
            <h2 className="text-3xl font-bold text-white">Ready to Take Your Content Further?</h2>
            <p className="mx-auto mt-3 max-w-xl text-[15px] text-slate-300">
              Join creators building structured, compliant partnerships with regulated gaming brands.
            </p>
            <Link to="/register" className="btn btn-primary btn-lg mt-7 group">
              Start Your Application <ArrowRight className="h-4.5 w-4.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
