# Supreme AI

Supreme AI is a demo SaaS platform for multi-inbox email automation with natural-language rules, document intelligence, safe approvals, and OpenRouter-backed orchestration.

## Stack

- Next.js 16 + TypeScript
- Tailwind CSS
- PostgreSQL + Prisma
- BullMQ + Redis
- OpenRouter integration
- Gmail OAuth abstraction

## Quick start

1. Install dependencies:
   `npm install`
2. Copy `.env.example` to `.env`
3. Make sure PostgreSQL is running on `localhost:5432`
4. Make sure Redis is running on `127.0.0.1:6379`
5. Generate Prisma client:
   `npm run prisma:generate`
6. Run migrations:
   `npm run prisma:migrate`
7. Seed demo data:
   `npm run db:seed`
8. Start the app:
   `npm run dev`
9. Start the worker in another terminal:
   `npm run worker`

## Demo login

- Email: `admin@supreme.com`
- Password: set `SEED_ADMIN_PASSWORD` before running `npm run db:seed`

## Useful commands

- `npm run db:seed`
- `npm run db:studio`
- `npm run scenario:print`
- `npm run lint`
- `npm run typecheck`

## Orchestration notes

- Default demo routing now prefers `openrouter/free` for low-cost stages, with `openrouter/auto` as fallback.
- Workspace AI policy lives in the AI settings screen and controls safe auto-execution, forced approvals, and auto-send restrictions.
- The app reads both `.env.local` and `.env`, with `.env.local` taking precedence.
- For a consistent local setup, keep both files pointed at the same database name unless you intentionally want separate environments.

## Important env vars

- `DATABASE_URL`
- `OPENROUTER_API_KEY`
- `DEMO_FREE_MODEL`
- `LOCAL_STORAGE_ROOT`
- `MAX_UPLOAD_SIZE_BYTES`
- `REDIS_URL`

## Phase docs

- `docs/phase-1.md`
- `docs/phase-4.md`
- `docs/example-rules.md`
- `docs/test-scenarios.md`
