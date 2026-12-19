import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BadgeCheck,
  CircleDollarSign,
  ClipboardList,
  FileCheck2,
  Globe2,
  Handshake,
  LineChart,
  Mail,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { PageHero } from '../../components/PublicLayout';
import { Reveal } from '../../components/Reveal';

const OFFERINGS = [
  {
    icon: Users,
    title: 'Pre-screened creator network',
    text: 'Every creator completes a detailed application covering platforms, audience geography, age distribution and engagement. Our team reviews each applicant individually before approval.',
  },
  {
    icon: ShieldCheck,
    title: 'Verification-first matching',
    text: 'We record your licensing authority, licence number, evidence sources, permitted jurisdictions and expiry date. Opportunities are only created against a current, valid verification.',
  },
  {
    icon: Globe2,
    title: 'Jurisdiction-aware campaigns',
    text: 'The platform checks that your permitted jurisdictions cover the creator’s country and every primary audience market before a proposal can progress.',
  },
  {
    icon: ClipboardList,
    title: 'End-to-end campaign coordination',
    text: 'From initial outreach and negotiation notes to contracts, deliverables, revisions and completion — all handled in one structured record.',
  },
  {
    icon: LineChart,
    title: 'Reporting and oversight',
    text: 'Deliverables and campaign milestones are tracked with timestamps. Commission and payout obligations are recorded at the contract level for transparent reconciliation.',
  },
  {
    icon: FileCheck2,
    title: 'Compliance documentation',
    text: 'Disclosure plans, responsible gambling messaging, platform rules and jurisdiction restrictions are reviewed and attested before any agreement is drafted.',
  },
];

export default function ForPartners() {
  return (
    <>
      <PageHero
        eyebrow="For Partners"
        title={
          <>
            Reach engaged audiences with <span className="gradient-text">compliant creator partnerships.</span>
          </>
        }
        description="BackerBridge works with licensed online casino operators to source, structure and manage creator sponsorships. We do the screening, compliance groundwork and day-to-day coordination — you get a clear view of every campaign."
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <Link to="/contact" className="btn btn-cyan btn-lg group">
            Contact Our Partnerships Team <ArrowRight className="h-4.5 w-4.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
          <Link to="/responsible-marketing-policy" className="btn btn-secondary btn-lg">
            Responsible Marketing Policy
          </Link>
        </div>
      </PageHero>

      <section className="py-20">
        <div className="container-bb">
          <Reveal className="mx-auto max-w-2xl text-center">
            <p className="eyebrow justify-center">How we work with operators</p>
            <h2 className="mt-4 text-3xl font-bold text-white sm:text-4xl">A brokerage service designed for regulated markets</h2>
            <p className="mt-4 text-[15px] leading-relaxed text-muted">
              Gambling advertising carries legal, regulatory and reputational obligations. Our workflow is built so none of them are treated as an
              afterthought.
            </p>
          </Reveal>
          <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {OFFERINGS.map((o, i) => (
              <Reveal key={o.title} delay={i * 60}>
                <article className="card h-full p-6 transition-all duration-300 hover:-translate-y-0.5 hover:border-accent/35">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent/10 text-accent ring-1 ring-accent/20">
                    <o.icon className="h-5 w-5" aria-hidden />
                  </span>
                  <h3 className="mt-5 text-[17px] font-semibold text-white">{o.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{o.text}</p>
                </article>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="border-y border-line/70 bg-surface/50 py-20">
        <div className="container-bb grid gap-12 lg:grid-cols-2 lg:items-center">
          <Reveal>
            <p className="eyebrow">Verification workflow</p>
            <h2 className="mt-4 text-3xl font-bold text-white sm:text-4xl">No operator is treated as licensed by default.</h2>
            <p className="mt-4 text-[15px] leading-relaxed text-muted">
              Before any creator opportunity can be linked to an operator, a BackerBridge compliance reviewer must record authoritative evidence of the
              operator’s licence. Creating a partner record never classifies an operator as licensed.
            </p>
            <div className="mt-7 space-y-4">
              {[
                { icon: BadgeCheck, title: 'Evidence recorded by a reviewer', text: 'Licensing authority, licence number, official source links and a written evidence summary.' },
                { icon: Globe2, title: 'Permitted jurisdictions listed explicitly', text: 'Only markets where the operator is properly licensed and where BackerBridge supports creator partnerships.' },
                { icon: ShieldCheck, title: 'Expiry monitoring and revocation', text: 'Expired or revoked verifications immediately block related opportunities and surface alerts to staff.' },
              ].map((item) => (
                <div key={item.title} className="flex gap-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent">
                    <item.icon className="h-4.5 w-4.5" aria-hidden />
                  </span>
                  <div>
                    <h3 className="text-[15px] font-semibold text-white">{item.title}</h3>
                    <p className="mt-0.5 text-sm leading-relaxed text-muted">{item.text}</p>
                  </div>
                </div>
              ))}
            </div>
          </Reveal>

          <Reveal delay={120}>
            <div className="card p-6 sm:p-8">
              <h3 className="text-lg font-semibold text-white">What a partnership looks like</h3>
              <div className="mt-6 space-y-3">
                {[
                  { icon: Handshake, step: 'Discovery', text: 'We discuss your brand, target markets, permitted jurisdictions and creator criteria.' },
                  { icon: Users, step: 'Shortlist', text: 'Our team identifies approved creators whose audience and content fit your requirements.' },
                  { icon: CircleDollarSign, step: 'Proposal', text: 'Commercial terms, deliverables and duration are documented and shared with the creator for acceptance.' },
                  { icon: ShieldCheck, step: 'Compliance & agreement', text: 'Required attestations are completed, the agreement is signed and countersigned, and the campaign begins.' },
                  { icon: ClipboardList, step: 'Delivery & reporting', text: 'Deliverables are submitted, reviewed and tracked to completion, with commission recorded transparently.' },
                ].map((s, i) => (
                  <div key={s.step} className="flex items-start gap-3.5 rounded-xl border border-line/80 bg-surface/60 p-3.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-xs font-bold text-brand-light">{i + 1}</span>
                    <div>
                      <p className="text-sm font-semibold text-white">{s.step}</p>
                      <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{s.text}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="py-20">
        <div className="container-bb">
          <div className="relative overflow-hidden rounded-3xl border border-accent/25 bg-gradient-to-br from-accent/12 via-card to-brand/15 px-6 py-14 text-center sm:px-12">
            <Mail className="mx-auto mb-5 h-7 w-7 text-accent" aria-hidden />
            <h2 className="text-3xl font-bold text-white">Interested in working with BackerBridge?</h2>
            <p className="mx-auto mt-3 max-w-xl text-[15px] leading-relaxed text-slate-300">
              Tell us about your brand, the markets you are licensed in and the type of creator partnerships you are considering. Our partnerships team
              will respond within two business days.
            </p>
            <Link to="/contact" className="btn btn-cyan btn-lg mt-7 group">
              Start a Partner Conversation <ArrowRight className="h-4.5 w-4.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
            <p className="mt-5 text-xs text-slate-400">
              Partner enquiries are handled confidentially. A dedicated partner portal for operators is planned for a future release.
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
