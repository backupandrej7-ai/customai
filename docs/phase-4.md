# Supreme AI Phase 4

## What this phase adds

- Seeded Prisma demo data covering users, workspace, email profiles, structured rules, uploaded documents, indexed chunks, inbound emails, simulation runs, proposed actions, approval requests, and audit events.
- Environment template for local and hosted setup.
- A machine-readable demo scenario pack for the six core MVP flows.
- Local run instructions and deployment notes for Vercel plus the background worker process.

## Seed command

```bash
npm run db:seed
```

This executes `prisma/seed.ts` and loads the `supreme-ai-demo` workspace.

## Seed contents

- Owner user: `admin@supreme.com`
- Demo workspace: `supreme-ai-demo`
- Email profiles:
  - `backupandrej7@gmail.com`
  - `sales@supreme-ai.demo`
- Seeded rules:
  - high-value invoice review
  - urgent contract expiry
  - VIP complaint escalation
  - overdue spreadsheet summary
  - battery shipping knowledge reply
  - quote request draft
- Seeded documents:
  - battery shipping policy
  - moving price matrix
  - contract renewal calendar
  - deadline tracker
- Seeded emails and runs aligned to the six core scenarios

## Scenario fixtures

The source of truth for scenario payloads is:

- `lib/demo/scenarios.ts`

Print them with:

```bash
npm run scenario:print
```

## Environment setup

Copy `.env.example` to `.env` and fill in the values you need.

Minimum local values:

```env
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/supreme_ai
DEMO_AUTH_BYPASS=true
REDIS_URL=redis://127.0.0.1:6379
LOCAL_STORAGE_ROOT=./data
```

Optional but recommended for full AI flows:

```env
OPENROUTER_API_KEY=...
OPENROUTER_HTTP_REFERER=http://localhost:3000
```

Optional for Gmail OAuth:

```env
GMAIL_CLIENT_ID=...
GMAIL_CLIENT_SECRET=...
GMAIL_REDIRECT_URI=http://localhost:3000/api/email-profiles/oauth/google
```

## Local run instructions

1. Install dependencies:
   `npm install`
2. Generate Prisma client:
   `npm run prisma:generate`
3. Apply migrations:
   `npm run prisma:migrate`
4. Seed the demo workspace:
   `npm run db:seed`
5. Start the frontend:
   `npm run dev`
6. Start the worker in another terminal:
   `npm run worker`
7. Optional:
   `npm run db:studio`

## Deployment notes

### Frontend

- Deploy the Next.js app on Vercel.
- Set all environment variables from `.env.example`.
- Use a hosted PostgreSQL instance for `DATABASE_URL`.
- Configure `OPENROUTER_HTTP_REFERER` to the deployed application URL.

### Worker

- Run `scripts/worker.ts` on a separate Node-compatible worker host.
- The worker requires the same `REDIS_URL` and `DATABASE_URL` values as the app.
- Keep long-running queues outside Vercel serverless functions.

### Gmail OAuth

- Add the deployed callback URL to Google Cloud OAuth credentials.
- Keep scopes limited to readonly, labels, and compose.
- Do not enable automatic sending without explicit approval policies.

### Storage

- Local demo mode uses `LOCAL_STORAGE_ROOT`.
- For production, replace local storage with object storage while keeping the same `storageKey` contract.
