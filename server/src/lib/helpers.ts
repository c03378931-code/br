import type { Request } from 'express';
import countriesLib from 'country-list';
import { z } from 'zod';
import { unprocessable } from './errors.js';

// ---------------------------------------------------------------------------
// JSON helpers for text columns
// ---------------------------------------------------------------------------

export function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function toJson(value: unknown): string {
  return JSON.stringify(value);
}

// ---------------------------------------------------------------------------
// Request helpers
// ---------------------------------------------------------------------------

export function clientIp(req: Request): string | undefined {
  const ip = req.ip ?? req.socket?.remoteAddress;
  return ip ? ip.replace(/^::ffff:/, '') : undefined;
}

export function userAgentOf(req: Request): string | undefined {
  const ua = req.headers['user-agent'];
  return typeof ua === 'string' ? ua.slice(0, 400) : undefined;
}

export function firstParam(value: unknown): string | undefined {
  if (Array.isArray(value)) return typeof value[0] === 'string' ? value[0] : undefined;
  return typeof value === 'string' ? value : undefined;
}

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

/** Flatten Zod issues into a { field: message } map for form display. */
export function zodFields(error: z.ZodError, prefix = ''): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const path = [prefix, ...issue.path.map(String)].filter(Boolean).join('.') || '_form';
    if (!fields[path]) fields[path] = issue.message;
  }
  return fields;
}

export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw unprocessable('Please check the highlighted fields and try again.', zodFields(result.error));
  }
  return result.data;
}

export function parseQuery<T extends z.ZodType>(schema: T, query: unknown): z.infer<T> {
  const result = schema.safeParse(query);
  if (!result.success) {
    throw unprocessable('Invalid query parameters.', zodFields(result.error));
  }
  return result.data;
}

/** Pagination params used by list endpoints. */
export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export function pageArgs(page: number, pageSize: number) {
  return { skip: (page - 1) * pageSize, take: pageSize };
}

export function paged<T>(items: T[], total: number, page: number, pageSize: number) {
  return { items, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

/** Case-insensitive "contains" filter that works on SQLite and PostgreSQL. */
export function ciContains(term: string): { contains: string; mode?: 'insensitive' } {
  if (process.env.DATABASE_PROVIDER === 'postgresql') return { contains: term, mode: 'insensitive' };
  return { contains: term };
}

// ---------------------------------------------------------------------------
// Countries (ISO 3166-1 alpha-2)
// ---------------------------------------------------------------------------

const rawCountries: Array<{ code: string; name: string }> = countriesLib.getData();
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
  PS: 'Palestine',
  CD: 'DR Congo',
  CG: 'Congo',
  LA: 'Laos',
  MO: 'Macau',
  TW: 'Taiwan',
  BN: 'Brunei',
  CV: 'Cabo Verde',
  CI: "Côte d'Ivoire",
  CZ: 'Czechia',
  SZ: 'Eswatini',
  FM: 'Micronesia',
  TR: 'Türkiye',
  VA: 'Vatican City',
  AE: 'United Arab Emirates',
  NL: 'Netherlands',
  PH: 'Philippines',
  BS: 'Bahamas',
  GM: 'Gambia',
  NG: 'Niger',
  SD: 'Sudan',
};

export const COUNTRY_MAP: Map<string, string> = new Map(
  rawCountries.map((c) => [c.code, NAME_FIXES[c.code] ?? c.name.replace(/ \(the\)$/i, '').replace(/^the /i, '')]),
);
export const COUNTRY_CODES: string[] = [...COUNTRY_MAP.keys()].sort();

export function isValidCountryCode(code: string): boolean {
  return COUNTRY_MAP.has(code);
}

export function countryName(code: string): string {
  return COUNTRY_MAP.get(code) ?? code;
}

export const countryCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine((v) => COUNTRY_MAP.has(v), 'Select a valid country.');

// ---------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60 * 1000);
}

export function ageFromDob(dob: Date, now = new Date()): number {
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const m = now.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < dob.getUTCDate())) age--;
  return age;
}

export function formatMoney(cents: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(
      cents / 100,
    );
  } catch {
    return `${currency} ${(cents / 100).toFixed(2)}`;
  }
}
