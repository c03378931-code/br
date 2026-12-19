import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/db.js';
import type { Db } from '../lib/db.js';
import {
  APPROVED_APPLICATION_STATUSES,
  APPLICATION_STATUS_LABELS,
  COMPLIANCE_CHECKS_META,
  COMPLIANCE_POLICY,
  type ApplicationStatus,
  type ComplianceCheckKey,
} from '../domain/constants.js';
import { assembleApplicationData, deriveAudienceStats, type ApplicationData } from '../domain/application.js';
import { ageFromDob, countryName, parseJson } from '../lib/helpers.js';

export interface JurisdictionRuleLike {
  code: string;
  name: string;
  creatorAllowed: boolean;
  partnerOperationsAllowed: boolean;
  minCreatorAge: number;
  notes: string | null;
}

const UNKNOWN_RULE = (code: string): JurisdictionRuleLike => ({
  code,
  name: countryName(code),
  creatorAllowed: false,
  partnerOperationsAllowed: false,
  minCreatorAge: 18,
  notes: 'No jurisdiction rule configured — restricted by default.',
});

export async function getJurisdictionRule(code: string, db: Db = prisma): Promise<JurisdictionRuleLike> {
  const rule = await db.jurisdictionRule.findUnique({ where: { code } });
  return rule ?? UNKNOWN_RULE(code);
}

export async function getJurisdictionRulesMap(db: Db = prisma): Promise<Map<string, JurisdictionRuleLike>> {
  const rules = await db.jurisdictionRule.findMany();
  return new Map(rules.map((r) => [r.code, r]));
}

export function ruleOrUnknown(map: Map<string, JurisdictionRuleLike>, code: string): JurisdictionRuleLike {
  return map.get(code) ?? UNKNOWN_RULE(code);
}

// ---------------------------------------------------------------------------
// Partner verification helpers
// ---------------------------------------------------------------------------

export interface VerificationLike {
  id: string;
  authority: string;
  licenseNumber: string;
  permittedJurisdictions: string;
  sourceUrls: string;
  evidenceSummary: string;
  verifiedAt: Date;
  expiresAt: Date;
  status: string;
  revokedAt: Date | null;
  revocationReason: string | null;
}

export function isVerificationCurrent(v: { status: string; expiresAt: Date }, now = new Date()): boolean {
  return v.status === 'VALID' && v.expiresAt.getTime() > now.getTime();
}

export function pickActiveVerification<T extends VerificationLike>(verifications: T[], now = new Date()): T | null {
  const valid = verifications
    .filter((v) => isVerificationCurrent(v, now))
    .sort((a, b) => b.verifiedAt.getTime() - a.verifiedAt.getTime());
  return valid[0] ?? null;
}

/** Overall verification state for display. */
export function verificationState(verifications: VerificationLike[], now = new Date()) {
  const active = pickActiveVerification(verifications, now);
  if (active) return { state: 'VERIFIED' as const, verification: active };
  const latest = [...verifications].sort((a, b) => b.verifiedAt.getTime() - a.verifiedAt.getTime())[0];
  if (!latest) return { state: 'NONE' as const, verification: null };
  if (latest.status === 'VALID') return { state: 'EXPIRED' as const, verification: latest };
  return { state: 'REVOKED' as const, verification: latest };
}

// ---------------------------------------------------------------------------
// Opportunity eligibility engine
// ---------------------------------------------------------------------------

export type OpportunityForCompliance = Prisma.SponsorshipOpportunityGetPayload<{
  include: {
    creatorProfile: true;
    application: { include: { responses: true; socialAccounts: true } };
    partner: { include: { verifications: true } };
  };
}>;

export interface EligibilityCheck {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface EligibilityResult {
  autoOk: boolean;
  checks: EligibilityCheck[];
  blockingReasons: string[];
  creator: {
    profileId: string;
    name: string;
    country: string;
    countryName: string;
    age: number;
    minAge: number;
    under18Pct: number;
    under21Pct: number;
    audienceCountries: string[];
  };
  verification: {
    id: string;
    authority: string;
    licenseNumber: string;
    verifiedAt: Date;
    expiresAt: Date;
    permittedJurisdictions: string[];
  } | null;
  complianceApproved: boolean;
  manualChecks: Record<ComplianceCheckKey, boolean>;
  manualChecksOutstanding: string[];
  /** True when compliance is approved, all manual attestations hold and no automatic check fails. */
  complianceValid: boolean;
  /** True when a compliance reviewer can approve right now (auto checks pass). */
  canApproveCompliance: boolean;
}

export function manualChecksFromJson(raw: string | null | undefined): Record<ComplianceCheckKey, boolean> {
  const parsed = parseJson<Record<string, unknown>>(raw, {});
  const out = {} as Record<ComplianceCheckKey, boolean>;
  for (const meta of COMPLIANCE_CHECKS_META) out[meta.key] = parsed[meta.key] === true;
  return out;
}

export function applicationDataFromApplication(app: {
  responses: Array<{ section: string; field: string; value: string }>;
  socialAccounts: Array<{
    platform: string;
    profileUrl: string;
    username: string;
    followers: number;
    avgViews: number | null;
    avgLiveViewers: number | null;
    postingFrequency: string;
    contentCategory: string;
  }>;
}): ApplicationData {
  return assembleApplicationData(
    app.responses,
    app.socialAccounts.map((p) => ({
      platform: p.platform,
      profileUrl: p.profileUrl,
      username: p.username,
      followers: p.followers,
      avgViews: p.avgViews,
      avgLiveViewers: p.avgLiveViewers,
      postingFrequency: p.postingFrequency,
      contentCategory: p.contentCategory,
    })),
  );
}

/**
 * Evaluate every automatic compliance requirement for an opportunity.
 * The result is always computed live from current records so that changed
 * circumstances (expired verification, revoked partner, application status,
 * jurisdiction rule changes) immediately block downstream stages.
 */
export async function evaluateOpportunityEligibility(
  opp: OpportunityForCompliance,
  db: Db = prisma,
  now = new Date(),
): Promise<EligibilityResult> {
  const rules = await getJurisdictionRulesMap(db);
  const creator = opp.creatorProfile;
  const age = ageFromDob(creator.dateOfBirth, now);
  const creatorRule = ruleOrUnknown(rules, creator.country);

  const checks: EligibilityCheck[] = [];
  const add = (key: string, label: string, ok: boolean, detail: string) => checks.push({ key, label, ok, detail });

  // 1. Creator application eligibility
  const appStatus = opp.application?.status;
  const creatorApproved = !!appStatus && APPROVED_APPLICATION_STATUSES.includes(appStatus);
  add(
    'creatorApproved',
    'Creator application approved',
    creatorApproved,
    creatorApproved
      ? `Application ${opp.application?.reference ?? ''} is ${APPLICATION_STATUS_LABELS[appStatus as ApplicationStatus] ?? appStatus}.`
      : `Application status is ${appStatus ? APPLICATION_STATUS_LABELS[appStatus as ApplicationStatus] ?? appStatus : 'not linked'}; only approved creators can be matched.`,
  );

  // 2. Creator age
  const ageOk = age >= creatorRule.minCreatorAge;
  add(
    'creatorAge',
    'Creator meets minimum age',
    ageOk,
    ageOk
      ? `Creator is ${age}; minimum age for ${creatorRule.name} is ${creatorRule.minCreatorAge}.`
      : `Creator is ${age}; minimum age for ${creatorRule.name} is ${creatorRule.minCreatorAge}.`,
  );

  // 3. Creator residence jurisdiction allowed
  const residenceOk = creatorRule.creatorAllowed;
  add(
    'creatorCountryAllowed',
    'Creator jurisdiction permitted',
    residenceOk,
    residenceOk
      ? `${creatorRule.name} is permitted for creator participation.`
      : `${creatorRule.name} is restricted by current jurisdiction policy.`,
  );

  // 4. Partner verification
  const verification = pickActiveVerification(opp.partner.verifications, now);
  const permitted = verification ? parseJson<string[]>(verification.permittedJurisdictions, []) : [];
  add(
    'partnerVerificationValid',
    'Partner licence verification current',
    !!verification,
    verification
      ? `${verification.authority} — licence ${verification.licenseNumber}; verified ${verification.verifiedAt.toISOString().slice(0, 10)}; valid until ${verification.expiresAt.toISOString().slice(0, 10)}.`
      : 'No current (unexpired, unrevoked) licence verification is recorded for this partner.',
  );

  // 5. Partner status
  const partnerStatusOk = ['VERIFIED', 'ACTIVE_PARTNER'].includes(opp.partner.status);
  add(
    'partnerStatusEligible',
    'Partner status eligible',
    partnerStatusOk,
    partnerStatusOk
      ? `Partner status is ${opp.partner.status.replace(/_/g, ' ').toLowerCase()}.`
      : `Partner status is ${opp.partner.status.replace(/_/g, ' ').toLowerCase()}; partner must be Verified or an Active Partner.`,
  );

  // Audience data
  const data = opp.application ? applicationDataFromApplication(opp.application) : null;
  const audienceCountries = data?.audience.primaryCountries ?? [];
  const stats = deriveAudienceStats(data?.audience.ageDistribution ?? {});
  const audienceDataComplete = !!data && audienceCountries.length > 0 && stats.totalPct === 100;

  add(
    'audienceDataComplete',
    'Audience data complete',
    audienceDataComplete,
    audienceDataComplete
      ? `Audience countries: ${audienceCountries.map(countryName).join(', ')}.`
      : 'Audience countries or age distribution are missing/incomplete on the application.',
  );

  // 6. Jurisdictions covered by verification
  const requiredJurisdictions = [...new Set([creator.country, ...audienceCountries])];
  const uncovered = requiredJurisdictions.filter((c) => !permitted.includes(c));
  const jurisdictionsOk = !!verification && uncovered.length === 0;
  add(
    'jurisdictionsCovered',
    'Verification covers creator & audience jurisdictions',
    jurisdictionsOk,
    verification
      ? uncovered.length === 0
        ? `Permitted jurisdictions cover ${requiredJurisdictions.map(countryName).join(', ')}.`
        : `Not covered by partner verification: ${uncovered.map(countryName).join(', ')}.`
      : 'No current verification with permitted jurisdictions.',
  );

  // 7. Restricted jurisdictions
  const restricted = requiredJurisdictions.filter((c) => !ruleOrUnknown(rules, c).partnerOperationsAllowed);
  const restrictedOk = restricted.length === 0;
  add(
    'restrictedJurisdictions',
    'No restricted jurisdictions involved',
    restrictedOk,
    restrictedOk
      ? 'No restricted jurisdictions in creator residence or audience countries.'
      : `Restricted by current policy: ${restricted.map(countryName).join(', ')}.`,
  );

  // 8. Audience age suitability
  const requires21 = requiredJurisdictions.some((c) => ruleOrUnknown(rules, c).minCreatorAge >= 21);
  const under18Limit = COMPLIANCE_POLICY.maxUnder18AudiencePct;
  const under21Limit = COMPLIANCE_POLICY.maxUnder21AudiencePctFor21Markets;
  const under18Ok = audienceDataComplete && stats.under18Pct <= under18Limit;
  const under21Ok = !requires21 || (audienceDataComplete && stats.under21Pct <= under21Limit);
  const ageSuitabilityOk = under18Ok && under21Ok;
  add(
    'audienceAgeSuitability',
    'Audience age suitability',
    ageSuitabilityOk,
    !audienceDataComplete
      ? 'Audience age distribution unavailable.'
      : ageSuitabilityOk
        ? `Under-18 share ${stats.under18Pct}% (limit ${under18Limit}%)${requires21 ? `; under-21 share ${stats.under21Pct}% (limit ${under21Limit}% for 21+ markets)` : ''}.`
        : `Audience is not age-suitable: under-18 share ${stats.under18Pct}% (limit ${under18Limit}%)${requires21 ? `, under-21 share ${stats.under21Pct}% (limit ${under21Limit}% for 21+ markets)` : ''}.`,
  );

  const autoOk = checks.every((c) => c.ok);
  const manualChecks = manualChecksFromJson(opp.complianceChecks);
  const manualChecksOutstanding = COMPLIANCE_CHECKS_META.filter((m) => !manualChecks[m.key]).map((m) => m.label);
  const complianceApproved = opp.complianceStatus === 'APPROVED' && !!opp.complianceReviewedAt;

  return {
    autoOk,
    checks,
    blockingReasons: checks.filter((c) => !c.ok).map((c) => `${c.label}: ${c.detail}`),
    creator: {
      profileId: creator.id,
      name: creator.preferredName || opp.application?.reference || 'Creator',
      country: creator.country,
      countryName: creatorRule.name,
      age,
      minAge: creatorRule.minCreatorAge,
      under18Pct: stats.under18Pct,
      under21Pct: stats.under21Pct,
      audienceCountries,
    },
    verification: verification
      ? {
          id: verification.id,
          authority: verification.authority,
          licenseNumber: verification.licenseNumber,
          verifiedAt: verification.verifiedAt,
          expiresAt: verification.expiresAt,
          permittedJurisdictions: permitted,
        }
      : null,
    complianceApproved,
    manualChecks,
    manualChecksOutstanding,
    complianceValid: complianceApproved && autoOk && manualChecksOutstanding.length === 0,
    canApproveCompliance: autoOk,
  };
}

/** Include clause used when loading an opportunity for compliance evaluation. */
export const opportunityComplianceInclude = {
  creatorProfile: true,
  application: { include: { responses: true, socialAccounts: true } },
  partner: { include: { verifications: true } },
} satisfies Prisma.SponsorshipOpportunityInclude;
