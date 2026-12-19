import { prisma } from '../src/lib/db.js';
import { seedAuthorization, seedJurisdictionRules, ensureSuperAdmin } from '../src/services/bootstrap.js';
import { config } from '../src/config.js';

async function main() {
  console.log('Seeding BackerBridge reference data...');
  await seedAuthorization(prisma);
  console.log('  ✓ Roles and permissions');
  const rules = await seedJurisdictionRules(prisma);
  console.log(`  ✓ Jurisdiction rules (${rules} created)`);

  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (adminEmail && adminPassword) {
    const result = await ensureSuperAdmin(prisma, {
      email: adminEmail,
      fullName: process.env.SEED_ADMIN_NAME ?? 'BackerBridge Administrator',
      password: adminPassword,
    });
    console.log(`  ✓ Super Administrator ${adminEmail} ${result.created ? 'created' : 'updated'} (MFA enrollment required at first sign-in)`);
  } else {
    const admins = await prisma.user.count({ where: { role: { key: 'SUPER_ADMIN' } } });
    if (admins === 0) {
      console.log('  ℹ No Super Administrator exists yet. Run `npm run create:admin` from the repo root to create one securely.');
    }
  }

  console.log(`\nReference data ready (${config.nodeEnv}). No demo or fake business records were created.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
