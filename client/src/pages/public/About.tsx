import { Link } from 'react-router-dom';
import { ArrowRight, Compass, HeartHandshake, Scale, ShieldCheck, Sparkles, Users } from 'lucide-react';
import { PageHero } from '../../components/PublicLayout';
import { Reveal } from '../../components/Reveal';

const VALUES = [
  {
    icon: ShieldCheck,
    title: 'Compliance comes first',
    text: 'We would rather turn down an opportunity than facilitate a sponsorship that targets the wrong audience or operates in an unsupported market. Age suitability, licensing evidence and jurisdiction rules are checked before commercial terms matter.',
  },
  {
    icon: Users,
    title: 'People, not just numbers',
    text: 'Follower counts are one signal among many. Our reviewers assess content quality, audience engagement, consistency and suitability — and every consequential decision is made by a person with a documented rationale.',
  },
  {
    icon: HeartHandshake,
    title: 'Transparent by design',
    text: 'Creators can see their application status, offers, agreements and campaign progress. Operators get a clear view of deliverables and obligations. Nothing important lives in a hidden inbox.',
  },
  {
    icon: Scale,
    title: 'Professional standards',
    text: 'We document verification, record every stage change and require human attestation for marketing compliance. Our agreements set out compensation, disclosure, payment and termination terms clearly.',
  },
];

export default function About() {
  return (
    <>
      <PageHero
        eyebrow="About Us"
        title={
          <>
            The bridge between creators and <span className="gradient-text">regulated gaming brands.</span>
          </>
        }
        description="BackerBridge is a specialist sponsorship brokerage. We exist to make partnerships between eligible content creators and licensed online casino operators structured, transparent and compliant."
      />

      <section className="py-20">
        <div className="container-bb grid gap-12 lg:grid-cols-[1.1fr_0.9fr]">
          <Reveal>
            <p className="eyebrow">Our story</p>
            <h2 className="mt-4 text-3xl font-bold text-white">Why BackerBridge exists</h2>
            <div className="prose-bb mt-5">
              <p>
                Sponsored content is now a major revenue channel for independent creators. Yet for gaming and casino sponsorships, the path from “interested”
                to “partnered” has traditionally been opaque: creators are unsure which operators are legitimate, what terms are fair, or whether their
                audience even qualifies. Operators, meanwhile, struggle to assess creators consistently and to document compliance.
              </p>
              <p>
                BackerBridge was created to close that gap. We act as an intermediary on both sides — sourcing suitable operators, verifying licensing evidence,
                coordinating negotiations, preparing agreements and overseeing campaigns through completion.
              </p>
              <p>
                Our approach borrows from professional agency practice and applies it to a heavily regulated category. Every creator application is reviewed
                individually. Every partner must have current, documented licensing evidence. Every opportunity passes through compliance gates before a
                contract can be drafted.
              </p>
              <h3>What we are — and what we are not</h3>
              <p>
                BackerBridge is a sponsorship brokerage and coordination platform. We are not a gambling operator, we do not accept wagers, and we do not
                provide legal advice. Our platform is built to surface compliance requirements and block unsupported activity — not to replace the advice of
                qualified legal and compliance professionals.
              </p>
            </div>
          </Reveal>

          <Reveal delay={120}>
            <div className="space-y-4">
              <div className="card p-6">
                <Compass className="h-5 w-5 text-accent" aria-hidden />
                <h3 className="mt-3.5 text-lg font-semibold text-white">Our mission</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  To help promising content creators build professional, sustainable sponsorships with regulated gaming brands — while upholding responsible
                  marketing standards and protecting audiences.
                </p>
              </div>
              <div className="card p-6">
                <Sparkles className="h-5 w-5 text-accent" aria-hidden />
                <h3 className="mt-3.5 text-lg font-semibold text-white">How we are building it</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  Stage 1 focuses on the public platform, creator accounts and applications, secure staff administration, partner verification and manual
                  partnership management. A dedicated operator portal, automated matching and expanded financial reporting are planned as the platform grows.
                </p>
              </div>
              <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.05] p-5 text-[13px] leading-relaxed text-amber-100/90">
                <strong className="font-semibold text-amber-200">Important note:</strong> jurisdiction-specific rules for gambling advertising change
                frequently. A qualified legal or compliance professional must review all requirements before real-money gambling sponsorships become operational.
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="border-y border-line/70 bg-surface/50 py-20">
        <div className="container-bb">
          <Reveal className="mx-auto max-w-2xl text-center">
            <p className="eyebrow justify-center">What guides us</p>
            <h2 className="mt-4 text-3xl font-bold text-white">Principles we operate by</h2>
          </Reveal>
          <div className="mt-12 grid gap-5 md:grid-cols-2">
            {VALUES.map((v, i) => (
              <Reveal key={v.title} delay={i * 70}>
                <article className="card h-full p-6">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand/10 text-brand-light ring-1 ring-brand/20">
                    <v.icon className="h-5 w-5" aria-hidden />
                  </span>
                  <h3 className="mt-5 text-lg font-semibold text-white">{v.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{v.text}</p>
                </article>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="py-20">
        <div className="container-bb text-center">
          <h2 className="text-3xl font-bold text-white">Let’s build something professional.</h2>
          <p className="mx-auto mt-3 max-w-xl text-[15px] text-muted">
            Whether you are a creator ready to apply or an operator exploring partnerships, we would like to hear from you.
          </p>
          <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link to="/register" className="btn btn-primary btn-lg group">
              Start Your Application <ArrowRight className="h-4.5 w-4.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link to="/contact" className="btn btn-secondary btn-lg">
              Contact Us
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
