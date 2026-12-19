#!/usr/bin/env node
/**
 * BackerBridge one-command local setup.
 *  1. Creates root `.env` from `.env.example` (with a freshly generated ENCRYPTION_KEY) if missing.
 *  2. Writes `server/.env` with DATABASE_URL so the Prisma CLI works from the server workspace.
 *  3. Applies database migrations and seeds RBAC roles + jurisdiction rules (no demo/fake data).
 *  4. Prints next steps.
 *
 * Usage: npm run setup
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(root, '.env');
const examplePath = path.join(root, '.env.example');
const serverEnvPath = path.join(root, 'server', '.env');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function generateKey() {
  return crypto.randomBytes(32).toString('hex');
}

function run(args, cwd = root) {
  // npm is a .cmd shim on Windows and needs a shell to spawn.
  const result = spawnSync(npmCmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.error) {
    console.error(`\nFailed to start: npm ${args.join(' ')} — ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`\nCommand failed: npm ${args.join(' ')}`);
    process.exit(result.status ?? 1);
  }
}

console.log('BackerBridge setup\n──────────────────');

if (!fs.existsSync(examplePath)) {
  console.error('Missing .env.example — cannot continue.');
  process.exit(1);
}

if (fs.existsSync(envPath)) {
  console.log('• .env already exists — leaving it untouched.');
} else {
  let content = fs.readFileSync(examplePath, 'utf8');
  content = content.replace(/^ENCRYPTION_KEY=.*$/m, `ENCRYPTION_KEY=${generateKey()}`);
  fs.writeFileSync(envPath, content, 'utf8');
  console.log('• Created .env with a newly generated ENCRYPTION_KEY.');
}

// Read DATABASE_URL from root .env for the Prisma CLI.
const rootEnv = fs.readFileSync(envPath, 'utf8');
const dbUrlMatch = rootEnv.match(/^DATABASE_URL=(.+)$/m);
const dbUrl = dbUrlMatch ? dbUrlMatch[1].trim().replace(/^"|"$/g, '') : 'file:./dev.db';

if (fs.existsSync(serverEnvPath)) {
  console.log('• server/.env already exists — leaving it untouched.');
} else {
  fs.writeFileSync(
    serverEnvPath,
    `# Used by the Prisma CLI (migrations/generate). Runtime config is read from the repo-root .env.\nDATABASE_URL="${dbUrl}"\n`,
    'utf8',
  );
  console.log('• Created server/.env with DATABASE_URL for Prisma CLI commands.');
}

console.log('• Applying database migrations…');
run(['run', 'db:deploy', '-w', 'server']);

console.log('• Seeding roles, permissions and jurisdiction rules…');
run(['run', 'db:seed', '-w', 'server']);

console.log(`
Setup complete.

Next steps:
  1. Create your Super Administrator account (password is printed once):
       npm run create:admin -w server -- --email you@example.com --name "Your Name"
  2. Start the app (API on :4000, web on :5173):
       npm run dev
  3. Sign in at http://localhost:5173/login and enrol two-factor authentication.
  4. In development, captured emails (verification links etc.) are viewable at:
       http://localhost:5173/dev/outbox
`);
