import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, '..');
const dbFile = path.join(serverRoot, 'prisma', 'test.db');
const prismaCli = path.resolve(serverRoot, '..', 'node_modules', 'prisma', 'build', 'index.js');

/** Create a fresh test database (with migrations, including the audit-log immutability triggers). */
export default async function setup(): Promise<void> {
  for (const suffix of ['', '-journal']) {
    fs.rmSync(`${dbFile}${suffix}`, { force: true });
  }
  fs.rmSync(path.join(here, '.tmp'), { recursive: true, force: true });

  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: serverRoot,
    env: { ...process.env, DATABASE_URL: 'file:./test.db' },
    stdio: 'pipe',
  });
}
