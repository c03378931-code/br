import {
  AUDIENCE_AGE_BUCKETS,
  CAMPAIGN_DURATIONS,
  CONTACT_METHODS,
  CONTENT_CATEGORIES,
  PARTNERSHIP_INTERESTS,
  PLATFORMS,
  POSTING_FREQUENCIES,
} from './constants.js';
import { COUNTRY_MAP, isValidCountryCode } from '../lib/helpers.js';

export interface PlatformEntry {
  platform: string;
  profileUrl: string;
  username: string;
  followers: number | null;
  avgViews: number | null;
  avgLiveViewers: number | null;
  postingFrequency: string;
  contentCategory: string;
}

export interface ApplicationData {
  personal: {
    legalName: string;
    preferredName: string;
    email: string;
    country: string;
    timezone: string;
    ageConfirmed: boolean;
    contactMethod: string;
  };
  platforms: PlatformEntry[];
  audience: {
    primaryCountries: string[];
    ageDistribution: Record<string, number | null>;
    engagementRate: number | null;
    contentLanguages: string[];
    monthlyReach: number | null;
    notes: string;
  };
  preferences: {
    partnershipTypes: string[];
    interestedInLivestreams: boolean | null;
    interestedInVideoIntegrations: boolean | null;
    preferredDuration: string;
    workedWithSponsors: boolean | null;
    previousSponsors: string;
    commercialExpectations: string;
    excludedCategories: string;
  };
  additional: {
    motivation: string;
  };
  consents: {
    termsAccepted: boolean;
    accuracyConfirmed: boolean;
    gamblingMarketingAck: boolean;
    disclosureAck: boolean;
  };
}

export function emptyApplicationData(): ApplicationData {
  return {
    personal: {
      legalName: '',
      preferredName: '',
      email: '',
      country: '',
      timezone: 'UTC',
      ageConfirmed: false,
      contactMethod: 'EMAIL',
    },
    platforms: [],
    audience: {
      primaryCountries: [],
      ageDistribution: Object.fromEntries(AUDIENCE_AGE_BUCKETS.map((b) => [b, null])),
      engagementRate: null,
      contentLanguages: [],
      monthlyReach: null,
      notes: '',
    },
    preferences: {
      partnershipTypes: [],
      interestedInLivestreams: null,
      interestedInVideoIntegrations: null,
      preferredDuration: '',
      workedWithSponsors: null,
      previousSponsors: '',
      commercialExpectations: '',
      excludedCategories: '',
    },
    additional: { motivation: '' },
    consents: {
      termsAccepted: false,
      accuracyConfirmed: false,
      gamblingMarketingAck: false,
      disclosureAck: false,
    },
  };
}

// ---------------------------------------------------------------------------
// Sanitising helpers (draft autosave must never crash on partial input)
// ---------------------------------------------------------------------------

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function s(v: unknown, max = 500): string {
  if (typeof v === 'string') return v.slice(0, max);
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

function b(v: unknown): boolean {
  return v === true;
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.floor(n));
}

function strArray(v: unknown, maxItems = 20, maxLen = 120): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const item of v) {
    if (typeof item !== 'string') continue;
    const t = item.trim().slice(0, maxLen);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function sanitizePlatforms(input: unknown): PlatformEntry[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 10).map((raw) => {
    const r = asRecord(raw);
    return {
      platform: s(r.platform, 20),
      profileUrl: s(r.profileUrl, 300).trim(),
      username: s(r.username, 80).trim(),
      followers: numOrNull(r.followers),
      avgViews: numOrNull(r.avgViews),
      avgLiveViewers: numOrNull(r.avgLiveViewers),
      postingFrequency: s(r.postingFrequency, 40),
      contentCategory: s(r.contentCategory, 60),
    };
  });
}

/** Coerce arbitrary client JSON into a safe, bounded ApplicationData draft. */
export function sanitizeDraft(input: unknown): ApplicationData {
  const root = asRecord(input);
  const base = emptyApplicationData();

  const personal = asRecord(root.personal);
  base.personal = {
    legalName: s(personal.legalName, 160).trim(),
    preferredName: s(personal.preferredName, 80).trim(),
    email: s(personal.email, 254).trim().toLowerCase(),
    country: s(personal.country, 2).toUpperCase(),
    timezone: s(personal.timezone, 64) || 'UTC',
    ageConfirmed: b(personal.ageConfirmed),
    contactMethod: CONTACT_METHODS.includes(s(personal.contactMethod, 20) as (typeof CONTACT_METHODS)[number])
      ? s(personal.contactMethod, 20)
      : 'EMAIL',
  };

  base.platforms = sanitizePlatforms(root.platforms);

  const audience = asRecord(root.audience);
  const age = asRecord(audience.ageDistribution);
  const ageDistribution: Record<string, number | null> = {};
  for (const bucket of AUDIENCE_AGE_BUCKETS) {
    const n = numOrNull(age[bucket]);
    ageDistribution[bucket] = n === null ? null : Math.min(100, n);
  }
  const engagementRaw = audience.engagementRate;
  let engagementRate: number | null = null;
  if (engagementRaw !== null && engagementRaw !== undefined && engagementRaw !== '') {
    const n = Number(engagementRaw);
    if (Number.isFinite(n)) engagementRate = Math.min(100, Math.max(0, Math.round(n * 100) / 100));
  }
  base.audience = {
    primaryCountries: strArray(audience.primaryCountries, 8).map((c) => c.toUpperCase()).filter((c) => isValidCountryCode(c)),
    ageDistribution,
    engagementRate,
    contentLanguages: strArray(audience.contentLanguages, 8, 60),
    monthlyReach: numOrNull(audience.monthlyReach),
    notes: s(audience.notes, 1000),
  };

  const prefs = asRecord(root.preferences);
  base.preferences = {
    partnershipTypes: strArray(prefs.partnershipTypes, 10).filter((p) =>
      (PARTNERSHIP_INTERESTS as readonly string[]).includes(p),
    ),
    interestedInLivestreams: typeof prefs.interestedInLivestreams === 'boolean' ? prefs.interestedInLivestreams : null,
    interestedInVideoIntegrations:
      typeof prefs.interestedInVideoIntegrations === 'boolean' ? prefs.interestedInVideoIntegrations : null,
    preferredDuration: CAMPAIGN_DURATIONS.includes(prefs.preferredDuration as (typeof CAMPAIGN_DURATIONS)[number])
      ? String(prefs.preferredDuration)
      : '',
    workedWithSponsors: typeof prefs.workedWithSponsors === 'boolean' ? prefs.workedWithSponsors : null,
    previousSponsors: s(prefs.previousSponsors, 1000),
    commercialExpectations: s(prefs.commercialExpectations, 2000),
    excludedCategories: s(prefs.excludedCategories, 1000),
  };

  const additional = asRecord(root.additional);
  base.additional = { motivation: s(additional.motivation, 5000) };

  const consents = asRecord(root.consents);
  base.consents = {
    termsAccepted: b(consents.termsAccepted),
    accuracyConfirmed: b(consents.accuracyConfirmed),
    gamblingMarketingAck: b(consents.gamblingMarketingAck),
    disclosureAck: b(consents.disclosureAck),
  };

  return base;
}

// ---------------------------------------------------------------------------
// Strict validation on submission
// ---------------------------------------------------------------------------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Platforms whose primary metric is concurrent live viewership rather than VOD views. */
export const STREAM_FIRST_PLATFORMS: string[] = ['TWITCH', 'KICK'];

const PLATFORM_HOSTS: Record<string, string[]> = {
  YOUTUBE: ['youtube.com', 'youtu.be'],
  TWITCH: ['twitch.tv'],
  KICK: ['kick.com'],
  TIKTOK: ['tiktok.com'],
  INSTAGRAM: ['instagram.com'],
  X: ['x.com', 'twitter.com'],
};

export function isValidProfileUrl(platform: string, raw: string): { ok: boolean; message?: string } {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, message: 'Enter a full URL starting with https://' };
  }
  if (!['http:', 'https:'].includes(url.protocol)) return { ok: false, message: 'URL must use http or https.' };
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const allowed = PLATFORM_HOSTS[platform];
  if (allowed && !allowed.some((a) => host === a || host.endsWith(`.${a}`))) {
    return { ok: false, message: `URL should be a ${allowed[0]} link for this platform.` };
  }
  if (url.pathname.replace(/\/+$/, '').length < 2) {
    return { ok: false, message: 'URL should link to the public profile or channel page.' };
  }
  return { ok: true };
}

export interface SubmitContext {
  email: string;
  country: string;
}

/** Validate the full application for submission. Returns { fieldPath: message }. */
export function validateApplicationForSubmit(data: ApplicationData, ctx: SubmitContext): Record<string, string> {
  const e: Record<string, string> = {};

  // Section 1 — Personal
  if (data.personal.legalName.trim().length < 2) e['personal.legalName'] = 'Enter your full legal name.';
  if (data.personal.preferredName.trim().length < 1) e['personal.preferredName'] = 'Enter your preferred name.';
  if (!data.personal.ageConfirmed) e['personal.ageConfirmed'] = 'You must confirm you meet the minimum age requirement.';
  if (!(CONTACT_METHODS as readonly string[]).includes(data.personal.contactMethod)) {
    e['personal.contactMethod'] = 'Select a preferred contact method.';
  }
  if (!data.personal.timezone) e['personal.timezone'] = 'Select your time zone.';
  if (data.personal.email && data.personal.email.toLowerCase() !== ctx.email.toLowerCase()) {
    e['personal.email'] = 'Email address must match your verified account email.';
  }
  if (data.personal.country && data.personal.country !== ctx.country) {
    e['personal.country'] = 'Country must match your account profile. Update it in Profile settings if needed.';
  }

  // Section 2 — Platforms
  if (data.platforms.length === 0) {
    e['platforms'] = 'Add at least one content platform.';
  }
  data.platforms.forEach((p, i) => {
    const pre = `platforms.${i}`;
    if (!(PLATFORMS as readonly string[]).includes(p.platform)) e[`${pre}.platform`] = 'Select a platform.';
    const urlCheck = isValidProfileUrl(p.platform, p.profileUrl);
    if (!urlCheck.ok) e[`${pre}.profileUrl`] = urlCheck.message ?? 'Enter a valid profile URL.';
    if (p.username.trim().length < 1) e[`${pre}.username`] = 'Enter the username or channel handle.';
    if (p.followers === null || p.followers < 0) e[`${pre}.followers`] = 'Enter your follower / subscriber count.';
    // Live-streaming-first platforms can report average concurrent viewers instead of VOD views.
    if (STREAM_FIRST_PLATFORMS.includes(p.platform)) {
      const hasViews = p.avgViews !== null && p.avgViews >= 0;
      const hasLive = p.avgLiveViewers !== null && p.avgLiveViewers >= 0;
      if (!hasViews && !hasLive) {
        e[`${pre}.avgLiveViewers`] = 'Enter your average concurrent live viewers (or average views).';
      }
    } else if (p.avgViews === null || p.avgViews < 0) {
      e[`${pre}.avgViews`] = 'Enter your average views per post/video.';
    }
    if (p.avgLiveViewers !== null && p.avgLiveViewers < 0) e[`${pre}.avgLiveViewers`] = 'Enter a valid number.';
    if (!(POSTING_FREQUENCIES as readonly string[]).includes(p.postingFrequency)) {
      e[`${pre}.postingFrequency`] = 'Select how often you post.';
    }
    if (!(CONTENT_CATEGORIES as readonly string[]).includes(p.contentCategory)) {
      e[`${pre}.contentCategory`] = 'Select your primary content category.';
    }
  });

  // Section 3 — Audience
  if (data.audience.primaryCountries.length === 0) {
    e['audience.primaryCountries'] = 'Select at least one primary audience country.';
  }
  if (data.audience.primaryCountries.length > 5) e['audience.primaryCountries'] = 'Select up to five primary audience countries.';
  let sum = 0;
  let anyAge = false;
  for (const bucket of AUDIENCE_AGE_BUCKETS) {
    const val = data.audience.ageDistribution[bucket];
    if (val === null || val === undefined) {
      e[`audience.ageDistribution.${bucket}`] = 'Enter a percentage (0–100).';
    } else {
      anyAge = true;
      if (val < 0 || val > 100) e[`audience.ageDistribution.${bucket}`] = 'Must be between 0 and 100.';
      sum += val;
    }
  }
  if (anyAge && sum !== 100) {
    e['audience.ageDistribution'] = `Audience age percentages must add up to 100% (currently ${sum}%).`;
  }
  if (data.audience.engagementRate === null) e['audience.engagementRate'] = 'Enter your average engagement rate.';
  if (data.audience.contentLanguages.length === 0) e['audience.contentLanguages'] = 'Add at least one content language.';
  if (data.audience.monthlyReach === null) e['audience.monthlyReach'] = 'Enter your estimated monthly reach.';

  // Section 4 — Preferences
  if (data.preferences.partnershipTypes.length === 0) {
    e['preferences.partnershipTypes'] = 'Select at least one partnership type.';
  }
  if (data.preferences.interestedInLivestreams === null) {
    e['preferences.interestedInLivestreams'] = 'Let us know if livestream sponsorships interest you.';
  }
  if (data.preferences.interestedInVideoIntegrations === null) {
    e['preferences.interestedInVideoIntegrations'] = 'Let us know if video integrations interest you.';
  }
  if (!(CAMPAIGN_DURATIONS as readonly string[]).includes(data.preferences.preferredDuration)) {
    e['preferences.preferredDuration'] = 'Select a preferred campaign duration.';
  }
  if (data.preferences.workedWithSponsors === null) {
    e['preferences.workedWithSponsors'] = 'Let us know if you have previously worked with sponsors.';
  }
  if (data.preferences.workedWithSponsors === true && data.preferences.previousSponsors.trim().length < 3) {
    e['preferences.previousSponsors'] = 'List a previous sponsor or briefly describe your experience.';
  }
  if (data.preferences.commercialExpectations.trim().length < 10) {
    e['preferences.commercialExpectations'] = 'Describe your commercial expectations (at least 10 characters).';
  }

  // Section 5 — Additional
  if (data.additional.motivation.trim().length < 40) {
    e['additional.motivation'] = 'Please write at least 40 characters about why you want to work with BackerBridge.';
  }

  // Section 6 — Consents
  if (!data.consents.termsAccepted) e['consents.termsAccepted'] = 'You must agree to the Terms of Service and Privacy Policy.';
  if (!data.consents.accuracyConfirmed) e['consents.accuracyConfirmed'] = 'You must confirm the information provided is accurate.';
  if (!data.consents.gamblingMarketingAck) {
    e['consents.gamblingMarketingAck'] = 'You must acknowledge the eligibility and responsible marketing requirements.';
  }
  if (!data.consents.disclosureAck) e['consents.disclosureAck'] = 'You must agree to disclose sponsored content clearly.';

  // Context checks
  if (!ctx.email || !EMAIL_RE.test(ctx.email)) e['personal.email'] = 'Your account email address is missing or invalid.';
  if (!COUNTRY_MAP.has(ctx.country)) e['personal.country'] = 'Your account country is missing or invalid.';

  return e;
}

/** Rebuild ApplicationData from stored ApplicationResponse rows + SocialAccount rows. */
export function assembleApplicationData(
  rows: Array<{ section: string; field: string; value: string }>,
  platforms: PlatformEntry[],
): ApplicationData {
  const raw: Record<string, unknown> = { platforms };
  for (const row of rows) {
    if (!['personal', 'audience', 'preferences', 'additional', 'consents'].includes(row.section)) continue;
    const section = (raw[row.section] as Record<string, unknown>) ?? {};
    try {
      section[row.field] = JSON.parse(row.value);
    } catch {
      section[row.field] = null;
    }
    raw[row.section] = section;
  }
  return sanitizeDraft(raw);
}

/** Convert ApplicationData into (section, field, jsonValue) rows for persistence. */
export function applicationDataToRows(data: ApplicationData): Array<{ section: string; field: string; value: string }> {
  const rows: Array<{ section: string; field: string; value: string }> = [];
  const sections = ['personal', 'audience', 'preferences', 'additional', 'consents'] as const;
  for (const section of sections) {
    const obj = data[section] as unknown as Record<string, unknown>;
    for (const [field, value] of Object.entries(obj)) {
      rows.push({ section, field, value: JSON.stringify(value ?? null) });
    }
  }
  return rows;
}

export interface AudienceStats {
  under18Pct: number;
  under21Pct: number;
  totalPct: number;
}

export function deriveAudienceStats(ageDistribution: Record<string, number | null | undefined>): AudienceStats {
  const under18 = Number(ageDistribution['U18'] ?? 0) || 0;
  const b1820 = Number(ageDistribution['18-20'] ?? 0) || 0;
  let total = 0;
  for (const bucket of AUDIENCE_AGE_BUCKETS) total += Number(ageDistribution[bucket] ?? 0) || 0;
  return { under18Pct: under18, under21Pct: under18 + b1820, totalPct: total };
}
