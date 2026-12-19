/**
 * Secure administrator onboarding.
 *
 * Usage:
 *   npm run create:admin -- --email admin@yourcompany.com --name "Jane Doe"
 *   (a strong temporary password is generated and printed ONCE)
 *
 * Optional: --password "..." to supply your own (not recommended on shared shells).
 * The account is created without MFA; the administrator must enrol an authenticator
 * app the first time they sign in before staff tools unlock.
 */
import { prisma } from '../src/lib/db.js';
import { ensureSuperAdmin } from '../src/services/bootstrap.js';
import { emailSchema, passwordSchema } from '../src/services/authService.js';
import { audit } from '../src/lib/audit.js';

function arg(name: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
}

async function main() {
  const email = arg('email')?.trim().toLowerCase();
  const name = arg('name')?.trim() || 'BackerBridge Administrator';
  const suppliedPassword = arg('password');

  if (!email) {
    console.error('Usage: npm run create:admin -- --email admin@example.com [--name "Full Name"] [--password "..."]');
    process.exit(1);
  }
  const emailResult = emailSchema.safeParse(email);
  if (!emailResult.success) {
    console.error('Invalid email address.');
    process.exit(1);
  }
  if (suppliedPassword) {
    const pw = passwordSchema.safeParse(suppliedPassword);
    if (!pw.success) {
      console.error(`Weak password: ${pw.error.issues[0]?.message ?? 'does not meet policy'}`);
      process.exit(1);
    }
  }

  const result = await ensureSuperAdmin(prisma, { email, fullName: name, password: suppliedPassword });
  await audit({
    actorId: result.userId,
    actorRole: 'SUPER_ADMIN',
    action: result.created ? 'staff.bootstrap_created' : 'staff.bootstrap_updated',
    entityType: 'User',
    entityId: result.userId,
    metadata: { via: 'cli' },
  });

  console.log(`\n✓ Super Administrator ${result.created ? 'created' : 'updated'}: ${email}`);
  if (result.generatedPassword) {
    console.log('\nTemporary password (shown once — store it in a password manager now):');
    console.log(`  ${result.generatedPassword}\n`);
  }
  console.log('Next steps:');
  console.log('  1. Sign in at /login with this email and password.');
  console.log('  2. You will be asked to enrol an authenticator app (MFA) before staff tools unlock.');
  console.log('  3. Invite other staff from Staff → Team.\n');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
