/**
 * Domain constants for BackerBridge.
 * Enum-like values are stored as strings in the database and validated here.
 */

export const ROLE_KEYS = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  ADMINISTRATOR: 'ADMINISTRATOR',
  APPLICATION_REVIEWER: 'APPLICATION_REVIEWER',
  PARTNERSHIP_MANAGER: 'PARTNERSHIP_MANAGER',
  CREATOR: 'CREATOR',
} as const;
export type RoleKey = (typeof ROLE_KEYS)[keyof typeof ROLE_KEYS];

export const PERMISSIONS = [
  { key: 'dashboard.view', description: 'View the staff overview dashboard' },
  { key: 'applications.view', description: 'View creator applications and applicant profiles' },
  { key: 'applications.review', description: 'Start reviews, add internal notes and score applications' },
  { key: 'applications.decide', description: 'Approve, reject and request information on applications' },
  { key: 'applications.assign', description: 'Assign applications to staff members' },
  { key: 'users.manage', description: 'Suspend or reactivate user accounts' },
  { key: 'creators.view', description: 'View approved creator directory and profiles' },
  { key: 'partners.view', description: 'View casino partner records' },
  { key: 'partners.manage', description: 'Create and edit partner records, statuses and contact history' },
  { key: 'partners.verify', description: 'Record and revoke licence verification evidence for partners' },
  { key: 'opportunities.view', description: 'View sponsorship opportunities and negotiations' },
  { key: 'opportunities.manage', description: 'Create opportunities, change stages, manage contracts, campaigns and payments' },
  { key: 'opportunities.compliance_review', description: 'Approve compliance reviews for sponsorship opportunities' },
  { key: 'messages.view', description: 'Read message threads' },
  { key: 'messages.send', description: 'Message active accounts and add internal notes' },
  { key: 'revenue.view', description: 'View commission and revenue reporting' },
  { key: 'audit.view', description: 'View the audit log' },
  { key: 'staff.manage', description: 'Invite and manage staff accounts and roles' },
  { key: 'settings.manage', description: 'Manage jurisdiction compliance rules and platform settings' },
] as const;
export type PermissionKey = (typeof PERMISSIONS)[number]['key'];

const REVIEWER_PERMS: PermissionKey[] = [
  'dashboard.view',
  'applications.view',
  'applications.review',
  'applications.decide',
  'creators.view',
  'messages.view',
  'messages.send',
];

const PARTNERSHIP_PERMS: PermissionKey[] = [
  'dashboard.view',
  'applications.view',
  'creators.view',
  'partners.view',
  'partners.manage',
  'opportunities.view',
  'opportunities.manage',
  'revenue.view',
  'messages.view',
  'messages.send',
];

const ADMIN_PERMS: PermissionKey[] = [
  ...REVIEWER_PERMS,
  'applications.assign',
  'users.manage',
  'partners.view',
  'partners.manage',
  'partners.verify',
  'opportunities.view',
  'opportunities.manage',
  'opportunities.compliance_review',
  'revenue.view',
  'audit.view',
];

export const ROLE_DEFINITIONS: Record<
  RoleKey,
  { name: string; description: string; isStaff: boolean; permissions: PermissionKey[] | 'ALL' }
> = {
  SUPER_ADMIN: {
    name: 'Super Administrator',
    description: 'Full platform access including staff accounts, roles, compliance settings and audit trail.',
    isStaff: true,
    permissions: 'ALL',
  },
  ADMINISTRATOR: {
    name: 'Administrator',
    description: 'Oversees applications, partnerships, compliance approvals and staff workflows.',
    isStaff: true,
    permissions: ADMIN_PERMS,
  },
  APPLICATION_REVIEWER: {
    name: 'Application Reviewer',
    description: 'Reviews creator applications, scores applicants and records eligibility decisions.',
    isStaff: true,
    permissions: REVIEWER_PERMS,
  },
  PARTNERSHIP_MANAGER: {
    name: 'Partnership Manager',
    description: 'Manages approved creators, partner records, sponsorship opportunities and campaigns.',
    isStaff: true,
    permissions: PARTNERSHIP_PERMS,
  },
  CREATOR: {
    name: 'Creator',
    description: 'Creator account: manages profile, application, messages and partnerships.',
    isStaff: false,
    permissions: [],
  },
};

export function roleHasPermission(roleKey: string, permission: string): boolean {
  if (roleKey === 'SUPER_ADMIN') return true;
  const def = ROLE_DEFINITIONS[roleKey as RoleKey];
  if (!def || def.permissions === 'ALL') return !!def;
  return def.permissions.includes(permission as PermissionKey);
}

// ---------------------------------------------------------------------------
// Application statuses & stages
// ---------------------------------------------------------------------------

export const APPLICATION_STATUSES = [
  'DRAFT',
  'PENDING_REVIEW',
  'UNDER_REVIEW',
  'ADDITIONAL_INFO_REQUIRED',
  'APPROVED',
  'REJECTED',
  'PARTNERSHIP_SOURCING',
  'OPPORTUNITY_AVAILABLE',
  'PARTNERSHIP_CONFIRMED',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  DRAFT: 'Draft',
  PENDING_REVIEW: 'Pending Review',
  UNDER_REVIEW: 'Under Review',
  ADDITIONAL_INFO_REQUIRED: 'Additional Information Required',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  PARTNERSHIP_SOURCING: 'Partnership Sourcing',
  OPPORTUNITY_AVAILABLE: 'Opportunity Available',
  PARTNERSHIP_CONFIRMED: 'Partnership Confirmed',
};

/** Statuses from which a creator may (re)submit their application. */
export const EDITABLE_APPLICATION_STATUSES: string[] = ['DRAFT', 'ADDITIONAL_INFO_REQUIRED'];

/** Statuses that count as an approved / eligible creator. */
export const APPROVED_APPLICATION_STATUSES: string[] = [
  'APPROVED',
  'PARTNERSHIP_SOURCING',
  'OPPORTUNITY_AVAILABLE',
  'PARTNERSHIP_CONFIRMED',
];

export const OPPORTUNITY_STAGES = [
  'OPPORTUNITY_IDENTIFIED',
  'CREATOR_ELIGIBILITY_CHECKED',
  'SPONSOR_CONTACTED',
  'AWAITING_RESPONSE',
  'NEGOTIATING',
  'OFFER_RECEIVED',
  'CREATOR_REVIEWING_OFFER',
  'COMPLIANCE_APPROVAL',
  'AGREEMENT_PENDING',
  'PARTNERSHIP_CONFIRMED',
  'CAMPAIGN_ACTIVE',
  'CAMPAIGN_COMPLETED',
] as const;

export const EXTRA_OPPORTUNITY_STAGES = ['DECLINED', 'CANCELLED', 'ON_HOLD'] as const;
export const ALL_OPPORTUNITY_STAGES = [...OPPORTUNITY_STAGES, ...EXTRA_OPPORTUNITY_STAGES] as const;
export type OpportunityStage = (typeof ALL_OPPORTUNITY_STAGES)[number];

export const STAGE_LABELS: Record<OpportunityStage, string> = {
  OPPORTUNITY_IDENTIFIED: 'Opportunity Identified',
  CREATOR_ELIGIBILITY_CHECKED: 'Creator Eligibility Checked',
  SPONSOR_CONTACTED: 'Sponsor Contacted',
  AWAITING_RESPONSE: 'Awaiting Response',
  NEGOTIATING: 'Negotiating',
  OFFER_RECEIVED: 'Offer Received',
  CREATOR_REVIEWING_OFFER: 'Creator Reviewing Offer',
  COMPLIANCE_APPROVAL: 'Compliance Approval',
  AGREEMENT_PENDING: 'Agreement Pending',
  PARTNERSHIP_CONFIRMED: 'Partnership Confirmed',
  CAMPAIGN_ACTIVE: 'Campaign Active',
  CAMPAIGN_COMPLETED: 'Campaign Completed',
  DECLINED: 'Declined',
  CANCELLED: 'Cancelled',
  ON_HOLD: 'On Hold',
};

export const TERMINAL_STAGES: string[] = ['CAMPAIGN_COMPLETED', 'DECLINED', 'CANCELLED'];

/** Stages at which the opportunity becomes visible in the creator's account. */
export const CREATOR_VISIBLE_STAGES: string[] = [
  'CREATOR_REVIEWING_OFFER',
  'COMPLIANCE_APPROVAL',
  'AGREEMENT_PENDING',
  'PARTNERSHIP_CONFIRMED',
  'CAMPAIGN_ACTIVE',
  'CAMPAIGN_COMPLETED',
  'DECLINED',
  'ON_HOLD',
];

/** Stages that represent a confirmed / active partnership for the creator. */
export const PARTNERSHIP_STAGES: string[] = [
  'PARTNERSHIP_CONFIRMED',
  'CAMPAIGN_ACTIVE',
  'CAMPAIGN_COMPLETED',
];

/** Stages shown in the creator's Partnerships area (includes the agreement/pre-signature stage). */
export const PARTNERSHIP_VISIBLE_STAGES: string[] = ['AGREEMENT_PENDING', ...PARTNERSHIP_STAGES];

export const CAMPAIGN_TYPES = [
  'FIXED_SPONSORSHIP',
  'VIDEO_INTEGRATION',
  'LIVESTREAM_SPONSORSHIP',
  'LONG_TERM_PARTNERSHIP',
  'PERFORMANCE_BASED',
  'HYBRID',
] as const;

export const CAMPAIGN_TYPE_LABELS: Record<string, string> = {
  FIXED_SPONSORSHIP: 'Fixed sponsorship payment',
  VIDEO_INTEGRATION: 'Sponsored video integration',
  LIVESTREAM_SPONSORSHIP: 'Livestream sponsorship',
  LONG_TERM_PARTNERSHIP: 'Long-term brand partnership',
  PERFORMANCE_BASED: 'Performance-based arrangement',
  HYBRID: 'Hybrid arrangement',
};

export const CONTRACT_STATUSES = [
  'NONE',
  'DRAFT',
  'SENT',
  'CREATOR_SIGNED',
  'FULLY_EXECUTED',
  'TERMINATED',
] as const;

export const CONTRACT_STATUS_LABELS: Record<string, string> = {
  NONE: 'No contract yet',
  DRAFT: 'Draft',
  SENT: 'Sent for signature',
  CREATOR_SIGNED: 'Signed by creator',
  FULLY_EXECUTED: 'Fully executed',
  TERMINATED: 'Terminated',
};

export const CAMPAIGN_STATUSES = ['PLANNED', 'LIVE', 'PAUSED', 'COMPLETED', 'CANCELLED'] as const;
export const DELIVERABLE_STATUSES = ['PENDING', 'SUBMITTED', 'APPROVED', 'REVISION_REQUESTED', 'CANCELLED'] as const;
export const PAYMENT_KINDS = ['COMMISSION', 'CREATOR_PAYOUT', 'ADJUSTMENT'] as const;
export const PAYMENT_STATUSES = ['OUTSTANDING', 'PAID', 'VOID'] as const;

export const PARTNER_STATUSES = [
  'PROSPECT',
  'CONTACTED',
  'IN_DISCUSSION',
  'VERIFIED',
  'ACTIVE_PARTNER',
  'INACTIVE',
  'REJECTED',
] as const;
export type PartnerStatus = (typeof PARTNER_STATUSES)[number];

export const PARTNER_STATUS_LABELS: Record<PartnerStatus, string> = {
  PROSPECT: 'Prospect',
  CONTACTED: 'Contacted',
  IN_DISCUSSION: 'In Discussion',
  VERIFIED: 'Verified',
  ACTIVE_PARTNER: 'Active Partner',
  INACTIVE: 'Inactive',
  REJECTED: 'Rejected',
};

// ---------------------------------------------------------------------------
// Application form option sets
// ---------------------------------------------------------------------------

export const PLATFORMS = ['YOUTUBE', 'TWITCH', 'KICK', 'TIKTOK', 'INSTAGRAM', 'X', 'OTHER'] as const;

export const PLATFORM_LABELS: Record<string, string> = {
  YOUTUBE: 'YouTube',
  TWITCH: 'Twitch',
  KICK: 'Kick',
  TIKTOK: 'TikTok',
  INSTAGRAM: 'Instagram',
  X: 'X (Twitter)',
  OTHER: 'Other',
};

export const CONTENT_CATEGORIES = [
  'Gaming & Esports',
  'Sports',
  'Entertainment & Reaction',
  'Comedy & Memes',
  'Lifestyle & Vlogs',
  'Tech & Hardware',
  'Finance & Business',
  'Education',
  'Music & Dance',
  'Fitness & Health',
  'Travel',
  'Food',
  'Other',
] as const;

export const POSTING_FREQUENCIES = [
  'Daily',
  '4–6 times per week',
  '2–3 times per week',
  'Weekly',
  'Less than weekly',
] as const;

export const CONTACT_METHODS = ['EMAIL', 'PHONE', 'OTHER'] as const;

export const PARTNERSHIP_INTERESTS = [
  'Fixed sponsorship payment',
  'Sponsored video integration',
  'Livestream sponsorship',
  'Long-term brand partnership',
  'Performance-based arrangement (where lawful)',
  'Affiliate / referral arrangement',
  'Other',
] as const;

export const CAMPAIGN_DURATIONS = [
  'One-off campaign',
  '1 month',
  '3 months',
  '6 months',
  '12 months',
  'Ongoing / long-term',
] as const;

export const AUDIENCE_AGE_BUCKETS = ['U18', '18-20', '21-24', '25-34', '35-44', '45-54', '55+'] as const;
export const AUDIENCE_AGE_LABELS: Record<string, string> = {
  U18: 'Under 18',
  '18-20': '18–20',
  '21-24': '21–24',
  '25-34': '25–34',
  '35-44': '35–44',
  '45-54': '45–54',
  '55+': '55+',
};

export const DOCUMENT_CATEGORIES = [
  'ANALYTICS_SCREENSHOT',
  'SUPPORTING_DOCUMENT',
  'MESSAGE_ATTACHMENT',
  'CONTRACT',
  'PARTNER_EVIDENCE',
  'STAFF_DOCUMENT',
] as const;

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'CHF', 'SEK', 'NOK', 'DKK', 'BRL', 'MXN', 'JPY', 'INR'] as const;

export const DEFAULT_COMMISSION_RATE_BPS = 1500; // 15.00%

// ---------------------------------------------------------------------------
// Compliance policy defaults
// (Policy thresholds are configurable defaults and must be reviewed by a
// qualified legal / compliance professional before real campaigns go live.)
// ---------------------------------------------------------------------------

export const COMPLIANCE_POLICY = {
  /** Applications reporting more than this % of under-18 audience are ineligible for gambling campaigns. */
  maxUnder18AudiencePct: 5,
  /** For campaigns in 21+ jurisdictions, more than this % of under-21 audience is ineligible. */
  maxUnder21AudiencePctFor21Markets: 15,
  /** Marketing must never be directed at minors. */
  minimumCampaignAudienceAge: 18,
} as const;

/**
 * Countries restricted by default policy for gambling sponsorship activity.
 * These defaults are deliberately conservative; the Super Administrator can
 * amend them in Staff → Settings after compliance/legal review.
 */
export const DEFAULT_RESTRICTED_COUNTRIES: Record<string, { minAge?: number; note: string }> = {
  KP: { note: 'Restricted by default policy — gambling advertising prohibited.' },
  IR: { note: 'Restricted by default policy — gambling advertising prohibited.' },
  SY: { note: 'Restricted by default policy — sanctions and advertising restrictions.' },
  CU: { note: 'Restricted by default policy — gambling advertising restrictions.' },
  RU: { note: 'Restricted by default policy — gambling advertising restrictions.' },
  BY: { note: 'Restricted by default policy — gambling advertising restrictions.' },
};

export const DEFAULT_MIN_AGE_OVERRIDES: Record<string, { minAge: number; note: string }> = {
  US: { minAge: 21, note: 'US operators require 21+ audiences; creator minimum age set to 21 by default policy.' },
};

export const COMPLIANCE_CHECKS_META = [
  {
    key: 'disclosurePlanConfirmed',
    label: 'Sponsorship disclosure plan in place',
    description: 'The partnership will be clearly disclosed as paid/sponsored advertising in every placement (e.g. "#ad", "Sponsored by …").',
  },
  {
    key: 'responsibleGamblingConfirmed',
    label: 'Responsible gambling messaging included',
    description: 'Deliverables include responsible-gambling messaging and age restrictions (18+/21+ as applicable) and do not target minors.',
  },
  {
    key: 'platformRulesConfirmed',
    label: 'Platform advertising rules reviewed',
    description: 'The content formats and placements comply with each platform’s gambling advertising policies (e.g. YouTube, Twitch, Kick, TikTok, Meta).',
  },
  {
    key: 'creativeAndTermsReviewed',
    label: 'Creative, terms and claims reviewed',
    description: 'Creative materials and proposed claims have been reviewed for accuracy and do not mislead or promote unsafe gambling behaviour.',
  },
  {
    key: 'jurisdictionRestrictionsConfirmed',
    label: 'Jurisdiction restrictions applied',
    description: 'Audience targeting and campaign distribution will be restricted to the verified permitted jurisdictions.',
  },
] as const;

export type ComplianceCheckKey = (typeof COMPLIANCE_CHECKS_META)[number]['key'];
