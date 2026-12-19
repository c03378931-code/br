import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import {
  DEFAULT_MIN_AGE_OVERRIDES,
  DEFAULT_RESTRICTED_COUNTRIES,
  PERMISSIONS,
  ROLE_DEFINITIONS,
  ROLE_KEYS,
  type RoleKey,
} from '../domain/constants.js';
import { COUNTRY_CODES, countryName } from '../lib/helpers.js';
import { hashPassword } from '../lib/crypto.js';
import type { Db } from '../lib/db.js';

/** Create/refresh permissions, roles and role-permission mappings. Idempotent. */
export async function seedAuthorization(db: Db): Promise<void> {
  for (const perm of PERMISSIONS) {
    await db.permission.upsert({
      where: { key: perm.key },
      create: { key: perm.key, description: perm.description },
      update: { description: perm.description },
    });
  }
  const allPermissions = await db.permission.findMany();
  const permByKey = new Map(allPermissions.map((p) => [p.key, p.id]));

  for (const [roleKey, def] of Object.entries(ROLE_DEFINITIONS) as Array<[RoleKey, (typeof ROLE_DEFINITIONS)[RoleKey]]>) {
    const role = await db.role.upsert({
      where: { key: roleKey },
      create: { key: roleKey, name: def.name, description: def.description, isStaff: def.isStaff },
      update: { name: def.name, description: def.description, isStaff: def.isStaff },
    });
    const wanted = def.permissions === 'ALL' ? allPermissions.map((p) => p.key) : def.permissions;
    await db.rolePermission.deleteMany({ where: { roleId: role.id } });
    for (const key of wanted) {
      const permissionId = permByKey.get(key);
      if (permissionId) {
        await db.rolePermission.create({ data: { roleId: role.id, permissionId } });
      }
    }
  }
}

/** Create jurisdiction rules for every ISO country with conservative default policy. Idempotent. */
export async function seedJurisdictionRules(db: Db): Promise<number> {
  let created = 0;
  for (const code of COUNTRY_CODES) {
    const existing = await db.jurisdictionRule.findUnique({ where: { code } });
    if (existing) continue;
    const restricted = DEFAULT_RESTRICTED_COUNTRIES[code];
    const ageOverride = DEFAULT_MIN_AGE_OVERRIDES[code];
    await db.jurisdictionRule.create({
      data: {
        code,
        name: countryName(code),
        creatorAllowed: !restricted,
        partnerOperationsAllowed: !restricted,
        minCreatorAge: ageOverride?.minAge ?? 18,
        notes: restricted?.note ?? ageOverride?.note ?? null,
      },
    });
    created++;
  }
  return created;
}

export function generateTempPassword(length = 20): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const special = '!@#$%^&*-_=+';
  const all = upper + lower + digits + special;
  const pick = (set: string) => set[crypto.randomInt(set.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(special)];
  while (chars.length < length) chars.push(pick(all));
  // Fisher-Yates shuffle with crypto randomness
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export interface EnsureSuperAdminInput {
  email: string;
  fullName: string;
  password?: string;
}

/** Create (or promote) a Super Administrator. Returns the generated password when one was not supplied. */
export async function ensureSuperAdmin(
  db: PrismaClient,
  input: EnsureSuperAdminInput,
): Promise<{ userId: string; created: boolean; generatedPassword?: string }> {
  const email = input.email.trim().toLowerCase();
  await seedAuthorization(db);
  const role = await db.role.findUniqueOrThrow({ where: { key: ROLE_KEYS.SUPER_ADMIN } });
  const existing = await db.user.findUnique({ where: { email } });
  const generatedPassword = input.password ? undefined : generateTempPassword(20);
  const password = input.password ?? generatedPassword!;
  const passwordHash = await hashPassword(password);
  const now = new Date();

  if (existing) {
    await db.user.update({
      where: { id: existing.id },
      data: {
        fullName: input.fullName,
        roleId: role.id,
        status: 'ACTIVE',
        emailVerifiedAt: existing.emailVerifiedAt ?? now,
        passwordHash,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });
    await db.$transaction([
      db.session.deleteMany({ where: { userId: existing.id } }),
      db.mfaChallenge.deleteMany({ where: { userId: existing.id } }),
    ]);
    return { userId: existing.id, created: false, generatedPassword };
  }

  const user = await db.user.create({
    data: {
      email,
      fullName: input.fullName,
      passwordHash,
      roleId: role.id,
      status: 'ACTIVE',
      emailVerifiedAt: now,
      notificationPreference: { create: {} },
    },
  });
  return { userId: user.id, created: true, generatedPassword };
}
