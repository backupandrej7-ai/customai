# Supreme AI Phase 1

## Architecture summary

Supreme AI is structured as a multi-tenant orchestration platform where each workspace owns email profiles, business rules, company documents, AI model routing, and audit history. Incoming emails are normalized into `EmailMessage` records, enriched by attachment and document intelligence, then evaluated against AI-parsed `ParsedRule` objects. Execution is intentionally split into safe stages: classify, extract facts, retrieve knowledge, plan actions, and either simulate, request approval, or execute low-risk actions.

## Recommended folder tree

```text
app/
  api/
    ai-settings/
    approvals/[approvalRequestId]/execute/
    audit/
    documents/
    documents/search/
    email-profiles/
    email-profiles/[profileId]/sync/
    health/
    processing/simulate/
    rules/
    rules/[ruleId]/simulate/
    workspaces/
  globals.css
  layout.tsx
  page.tsx
components/
  ui/
docs/
  phase-1.md
lib/
  ai/
    models.ts
    openrouter-provider.ts
  api/
    contracts.ts
    route-helpers.ts
  approvals/
    approval-service.ts
  audit/
    audit-logger.ts
    audit-service.ts
  auth/
    session.ts
  documents/
    document-service.ts
  email/
    email-profile-service.ts
    gmail-service.ts
  processing/
    processing-service.ts
  rules/
    json-schema.ts
    rule-service.ts
    schema.ts
  settings/
    model-config-service.ts
  workspaces/
    workspace-service.ts
  db.ts
  env.ts
  errors.ts
prisma/
  schema.prisma
prompts/
  action-planner.ts
  document-qa.ts
  email-classifier.ts
  fact-extractor.ts
  reply-drafter.ts
  rule-parser.ts
scripts/
types/
  domain.ts
```

## Phase 1 implementation notes

- `prisma/schema.prisma` defines the core tenancy, email, document, rule, run, approval, and audit models.
- `lib/rules/schema.ts` and `lib/rules/json-schema.ts` establish the internal structured rule contract.
- `lib/ai/openrouter-provider.ts` wraps OpenRouter with route-based model selection, demo-model preference, retries, and JSON-mode helpers.
- `prompts/` contains reusable deterministic prompt modules with strict JSON expectations.
- `app/api/**/route.ts` exposes the first API surface for workspace, rules, documents, sync, simulation, approvals, audit, and AI settings.

## Short implementation plan

1. Phase 2: replace service stubs with Prisma repositories, Gmail OAuth, file parsing, rule parsing, retrieval, orchestration, and BullMQ jobs.
2. Phase 3: build the enterprise dashboard, rules builder, inbox monitor, knowledge base, AI settings, and simulation UX.
3. Phase 4: add seeded demo data, tests, `.env.example`, deployment notes, and scenario walkthroughs.
