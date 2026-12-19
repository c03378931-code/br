import { assertProductionConfig, config } from './config.js';
import { createApp } from './app.js';
import { seedAuthorization, seedJurisdictionRules } from './services/bootstrap.js';
import { prisma } from './lib/db.js';

async function main(): Promise<void> {
  assertProductionConfig();

  // Ensure RBAC + jurisdiction reference data exists on boot (idempotent).
  await seedAuthorization(prisma);
  await seedJurisdictionRules(prisma);

  const app = createApp();
  const server = app.listen(config.port, () => {
    // eslint-disable-next-line no-console
    console.log(`BackerBridge API listening on http://localhost:${config.port} (${config.nodeEnv})`);
    // eslint-disable-next-line no-console
    console.log(`Email mode: ${config.emailMode}${config.emailMode === 'console' ? ' — captured emails are viewable at /dev/outbox in the web app' : ''}`);
    if (config.serveClient) {
      // eslint-disable-next-line no-console
      console.log(`Serving client build from ${config.clientDist}`);
    }
  });

  const shutdown = (signal: string) => {
    // eslint-disable-next-line no-console
    console.log(`\n${signal} received — shutting down gracefully.`);
    server.close(() => {
      prisma.$disconnect().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Fatal startup error:', err);
  process.exit(1);
});
