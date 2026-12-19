# BackerBridge

**Connecting Creators With Opportunity** — a sponsorship brokerage platform for creator applications, human review, partner verification, and campaign operations.

> **Compliance notice:** This software is an operational workflow tool, not legal advice and not a determination that any promotion is lawful. Before real gambling-related marketing, have qualified legal and compliance professionals review jurisdiction rules, operator licences, platform advertising policies, audience suitability, contracts, disclosures, and responsible-marketing materials. A creator's application approval is not sponsorship approval or a guarantee of work.

## Project status

The Stage 1 application, review, and manual partnership workflow is implemented. The server-side test suite covers authentication, applications, partners, opportunities, RBAC, and platform endpoints. A casino partner login portal and automated creator matching remain out of scope for this release. The product deliberately does not auto-approve creators, assume operators are licensed, or show fabricated activity metrics.

## Stack and structure

- `client/` — React 19, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query.
- `client/public/brand/` — responsive official-style BackerBridge SVG mark, dark/light wordmarks, compact wordmarks, and splash/icon variants; the app favicon and manifest use the blue-square icon.
- `server/` — Node.js, TypeScript, Express 5, Zod, Prisma 6.
- `server/prisma/schema.prisma` — local SQLite schema and checked-in development migrations.
- `server/prisma/postgres/schema.prisma` — PostgreSQL production schema; its migration folder includes the initial DDL and append-only audit-log triggers.
- Private uploads are stored outside the static client directory and downloaded only through permission-checked API routes.

## Requirements

- Node.js 20.19+ (Node 22 LTS recommended) and npm.
- SQLite is used for zero-config local development.
- PostgreSQL 15+ is recommended for deployment.
- A transactional SMTP provider for production email.

## Local setup

From the repository root:

```powershell
Copy-Item .env.example .env
npm.cmd install
npm.cmd run setup
npm.cmd run dev
```

The setup script installs/generates the Prisma client, applies the local SQLite migrations, and seeds built-in roles, permissions, and jurisdiction policy reference data. The local website is served at `http://localhost:5173`; the API listens on `http://localhost:4000` and is proxied by Vite.

If PowerShell blocks `npm.ps1`, use the `.cmd` shims shown above. The development email mode is `console`: messages are captured in `EmailOutbox`, not sent externally. Use `/dev/outbox` to inspect verification and invitation emails. This route is intentionally unavailable in production.

### Create the first Super Administrator

Use the interactive secure onboarding command; no default password or built-in admin account is provided:

```powershell
npm.cmd run create:admin -w server -- --email admin@example.com --name "BackerBridge Admin"
```

Follow the CLI prompt for the password. Then sign in at `/login` and enroll an authenticator at `/staff/mfa-setup`. Staff access is blocked until MFA is enabled.

### Useful local commands

```powershell
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
npm.cmd run db:migrate
npm.cmd run db:seed
```

The default test suite uses a separate SQLite test database and temporary uploads. It is not a production data reset. `db:reset` is destructive to the selected local database; check `DATABASE_URL` before using it.

## PostgreSQL deployment

1. Provision PostgreSQL and create an application database/user with least privilege.
2. Set `DATABASE_URL` to a `postgresql://...` connection string, `NODE_ENV=production`, `APP_URL` to the public **HTTPS** origin, `COOKIE_SECURE=true`, and a fresh 32-byte `ENCRYPTION_KEY` (64 hex characters or base64). Configure SMTP credentials and a durable private upload volume/object-storage integration.
3. Generate the PostgreSQL Prisma client and apply the PostgreSQL migrations:

```powershell
npm.cmd run db:generate:postgres -w server
npm.cmd run db:deploy:postgres -w server
npm.cmd run build
npm.cmd start
```

The Postgres commands explicitly select `server/prisma/postgres/schema.prisma`; ordinary local `db:migrate` continues to use SQLite. Do not mix the SQLite and PostgreSQL migration histories. Review the generated migration against your target PostgreSQL version before production rollout.

### Docker Compose

The included Compose example provisions PostgreSQL and the application. Copy `.env.example` to `.env`, set unique `POSTGRES_PASSWORD`, `ENCRYPTION_KEY`, public `APP_URL`, and SMTP settings, then run:

```powershell
docker compose up --build
```

The app waits for database health, runs the PostgreSQL migration deploy command, and serves the built Vite client from Express. Keep backups and uploaded documents in appropriately protected durable storage. Configure HTTPS termination at a trusted reverse proxy/load balancer; forward proxy headers only from trusted infrastructure and set `TRUST_PROXY` accordingly.

### Render (managed hosting)

A `render.yaml` blueprint is included for one Node web service plus PostgreSQL. Push the repository to GitHub, then in Render choose **New → Blueprint**, select the repository and apply it. Fill the values marked `sync: false` in the dashboard:

- `APP_URL` — the public HTTPS URL Render assigns (e.g. `https://backerbridge.onrender.com`) or your custom domain
- `ENCRYPTION_KEY` — generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
- `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `CONTACT_INBOX`

After the first successful deploy, open a Render Shell and create the first administrator:

```powershell
npm run create:admin -w server -- --email you@example.com --name "Your Name"
```

The command prints a one-time temporary password; sign in at `/login` and enrol an authenticator app.

Operational notes: free instances sleep when idle, and files uploaded to local disk are lost on redeploy unless a persistent disk is mounted at `UPLOAD_DIR`. Use a paid plan, durable disk, database backups and a custom domain for real traffic.

## Security and operations

- Passwords are hashed with Node.js `scrypt`; sessions are opaque, server-managed, and stored as token hashes. Cookies are HTTP-only and same-site; unsafe requests use CSRF double-submit validation plus Origin checks.
- Staff MFA uses TOTP with AES-256-GCM encrypted secrets and one-time recovery codes. Never reuse the local development key in production.
- RBAC is enforced on the API using database-backed permission assignments. Frontend navigation visibility is usability only, not authorization.
- Uploads are size/type/magic-byte checked, stored privately, and served only after server-side access checks. Treat files and URLs as untrusted input.
- Sensitive decisions and privileged actions are audited. Audit records are protected from update/delete at the database layer for SQLite and PostgreSQL.
- Rate limits, login lockout, email verification, request validation, Helmet headers, and safe rendering are enabled by default. Keep production behind HTTPS and use restrictive network/database access.
- Configure a retention/deletion policy with counsel. `DATA_RETENTION_YEARS` is a documented target, not an automated legal hold or deletion service.

## Roles and workflow

Built-in roles: Super Administrator, Administrator, Application Reviewer, Partnership Manager, and Creator. Staff users are invited by an authorized administrator; invitations expire, and staff must enroll MFA.

Administrators with `users.manage` can suspend any account temporarily (set period, ends automatically) or permanently from User Accounts. Suspension signs the person out everywhere, blocks every portal and API service, and emails them the reason, duration and an appeal link. Appeals are submitted without signing in at `/appeal-suspension`; staff review them in User Accounts and can reactivate the account or decline with a note. Every action is audited.

Creators register, verify email, complete the six-section autosaving application, upload private supporting material, and submit for human review. Reviewers can score, note, assign, request information, approve, or reject within permissions. Approval only establishes eligibility for consideration.

Submitted applications are automatically assigned to the least-loaded eligible staff member (round-robin tie-break among equal loads), respecting per-staff availability and maximum workload; if nobody is available, administrators are alerted and the application stays unassigned for manual assignment. Administrators can reassign with a reason, and the full assignment history is preserved. Staff track their own queue and follow-up reminders (overdue ones are highlighted) under My Assigned Creators, and creators see their assigned representative, status timeline and creator-visible updates in their dashboard.

Staff maintain casino partner records and independently record licensing authority, licence identifier, authoritative source URLs, permitted jurisdictions, evidence summary, verification date, and review/expiry date. A partner is not automatically considered licensed. Opportunity progression has a server-side state machine and live compliance checks; staff attestations cannot override failed automated jurisdiction, age, audience, or operator-verification rules. Contracts, campaigns, deliverables, payment records, notifications, internal/creator-visible threads, and creator experience reviews are tracked separately. Once a partnership is in place, staff can record operator-reported affiliate performance per period (signups, first-time depositors, deposits, wagers and net revenue); overlapping periods are rejected, every entry is audited, and creators see the real totals in their portal Performance page with no estimated or sample figures. Creators can link their casino affiliate ID or tracking link from that page, and staff verify each ID under Affiliate Accounts before it is trusted; BackerBridge never asks for or stores casino login credentials. Staff with `messages.send` can start a private conversation from Messages → New message with any active account — creator or team member — by searching by name or email; recipients get an in-app notification and a preference-aware email linking to the correct portal. Reviews require a verified creator account with a submitted application, remain private while pending, and appear publicly only after staff moderation. No sample testimonials are seeded.

## Tests

Run all API/integration tests:

```powershell
npm.cmd test
```

Run the client production compilation and bundle:

```powershell
npm.cmd run build -w client
```

Run type checks and server production build:

```powershell
npm.cmd run typecheck
npm.cmd run build -w server
```

The backend Vitest suite exercises registration, sign-in/MFA, email verification and reset flows, application drafts/submission/review, permission boundaries, private files, partner verification, opportunity eligibility/transitions, contracts, campaign actions, messaging, notifications, audit, and persistence. The current checked build is not a substitute for deployment-specific security review, legal approval, SMTP/provider validation, or browser/device acceptance testing.

## Production checklist

- [ ] Replace all example credentials and secrets; provide a unique `ENCRYPTION_KEY`.
- [ ] Use PostgreSQL migrations and a dedicated least-privilege database role.
- [ ] Set HTTPS `APP_URL`, secure cookies, trusted proxy configuration, and restrictive CORS/Origin policy.
- [ ] Configure production SMTP and verify email deliverability, domain authentication, and reset/invite links.
- [ ] Back up PostgreSQL and private documents; test restore procedures.
- [ ] Review application privacy, consent, retention, and deletion policy with counsel.
- [ ] Review gambling advertising, licensing evidence, age/audience rules, creator platform policies, disclosures, and each campaign contract with qualified professionals.
- [ ] Perform independent security testing, including MFA recovery, authorization boundaries, upload scanning, rate limits, and incident-response procedures.
- [ ] Create the first Super Administrator through the CLI; invite remaining staff; require MFA.
- [ ] Confirm legal footer copy and jurisdiction policy are approved for the markets in which the business will operate.
