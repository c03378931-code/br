import countryList from 'country-list';

const NAME_FIXES: Record<string, string> = {
  US: 'United States',
  GB: 'United Kingdom',
  RU: 'Russia',
  KR: 'South Korea',
  KP: 'North Korea',
  VN: 'Vietnam',
  IR: 'Iran',
  SY: 'Syria',
  BO: 'Bolivia',
  VE: 'Venezuela',
  TZ: 'Tanzania',
  MD: 'Moldova',
  CD: 'DR Congo',
  CG: 'Republic of the Congo',
  CI: "Côte d'Ivoire",
  CZ: 'Czechia',
  LA: 'Laos',
  PS: 'Palestine',
  TR: 'Türkiye',
  TW: 'Taiwan',
};

export interface Country {
  code: string;
  name: string;
}

let cached: Country[] | null = null;

export function countries(): Country[] {
  if (cached) return cached;
  const raw = countryList.getData() as Array<{ code: string; name: string }>;
  cached = raw
    .map((c) => ({ code: c.code.toUpperCase(), name: NAME_FIXES[c.code.toUpperCase()] ?? c.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return cached;
}

const nameMap = new Map<string, string>();
export function countryName(code: string | null | undefined): string {
  if (!code) return '—';
  const upper = code.toUpperCase();
  if (nameMap.size === 0) for (const c of countries()) nameMap.set(c.code, c.name);
  return nameMap.get(upper) ?? upper;
}

/** Common time zones for selectors, with UTC first. */
export function timezones(): string[] {
  let list: string[] = [];
  try {
    const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
    if (typeof supported === 'function') list = supported('timeZone');
  } catch {
    list = [];
  }
  if (list.length === 0) {
    list = [
      'UTC',
      'Europe/London',
      'Europe/Dublin',
      'Europe/Paris',
      'Europe/Berlin',
      'Europe/Madrid',
      'Europe/Rome',
      'Europe/Amsterdam',
      'Europe/Stockholm',
      'Europe/Warsaw',
      'America/New_York',
      'America/Chicago',
      'America/Denver',
      'America/Los_Angeles',
      'America/Toronto',
      'America/Sao_Paulo',
      'America/Mexico_City',
      'Asia/Dubai',
      'Asia/Kolkata',
      'Asia/Singapore',
      'Asia/Tokyo',
      'Asia/Seoul',
      'Australia/Sydney',
      'Pacific/Auckland',
    ];
  } else {
    list = ['UTC', ...list.filter((z) => z !== 'UTC')];
  }
  return list;
}

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'CHF', 'SEK', 'NOK', 'DKK', 'BRL', 'MXN', 'JPY', 'INR'] as const;

export const CAMPAIGN_TYPES: Array<{ value: string; label: string }> = [
  { value: 'FIXED_SPONSORSHIP', label: 'Fixed sponsorship payment' },
  { value: 'VIDEO_INTEGRATION', label: 'Sponsored video integration' },
  { value: 'LIVESTREAM_SPONSORSHIP', label: 'Livestream sponsorship' },
  { value: 'LONG_TERM_PARTNERSHIP', label: 'Long-term brand partnership' },
  { value: 'PERFORMANCE_BASED', label: 'Performance-based arrangement' },
  { value: 'HYBRID', label: 'Hybrid arrangement' },
];

export const PLATFORMS: Array<{ value: string; label: string }> = [
  { value: 'YOUTUBE', label: 'YouTube' },
  { value: 'TWITCH', label: 'Twitch' },
  { value: 'KICK', label: 'Kick' },
  { value: 'TIKTOK', label: 'TikTok' },
  { value: 'INSTAGRAM', label: 'Instagram' },
  { value: 'X', label: 'X (Twitter)' },
  { value: 'OTHER', label: 'Other' },
];

export const PLATFORM_LABELS: Record<string, string> = Object.fromEntries(PLATFORMS.map((p) => [p.value, p.label]));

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
];

export const POSTING_FREQUENCIES = ['Daily', '4–6 times per week', '2–3 times per week', 'Weekly', 'Less than weekly'];

export const PARTNERSHIP_INTERESTS = [
  'Fixed sponsorship payment',
  'Sponsored video integration',
  'Livestream sponsorship',
  'Long-term brand partnership',
  'Performance-based arrangement (where lawful)',
  'Affiliate / referral arrangement',
  'Other',
];

export const CAMPAIGN_DURATIONS = ['One-off campaign', '1 month', '3 months', '6 months', '12 months', 'Ongoing / long-term'];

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

export const AGE_LIMITS = {
  maxUnder18AudiencePct: 5,
  maxUnder21AudiencePctFor21Markets: 15,
};

export const STREAM_FIRST_PLATFORMS = ['TWITCH', 'KICK'];
