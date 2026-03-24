# Demo Test Scenarios

Use these scenarios to validate the seeded workspace after `db:seed`. The canonical machine-readable fixtures are in `lib/demo/scenarios.ts`.

## Core flows

1. Finance invoice threshold
   Expected:
   `invoice_review` intent, high-value invoice rule match, `APPLY_LABEL` plus `REQUEST_APPROVAL`.

2. Contract expiry urgency
   Expected:
   `contract_review` intent, urgent contract rule match, `Contracts/Urgent` label proposal.

3. Knowledge-based battery reply
   Expected:
   `shipping_policy_question` intent, compliance knowledge retrieval, draft payload with cited evidence.

4. VIP complaint escalation
   Expected:
   `complaint` intent, escalation and task proposals, approval request remains pending.

5. Spreadsheet overdue summary
   Expected:
   spreadsheet review intent, overdue row extraction from `deadline-tracker.csv`, summary action.

6. Quote drafting with pricing lookup
   Expected:
   `quote_request` intent, pricing knowledge retrieval, safe draft proposal with no auto-send.

## Suggested manual checks

1. Open the dashboard overview and confirm connected inboxes, rules, documents, processing runs, and audit cards render with non-empty values.
2. Open the Rules Builder page and preview one of the sample rules to confirm the parsed JSON shape matches the stored schema.
3. Open the Documents page and upload the CSV or TXT demo content to verify ingestion still works beyond seeded documents.
4. Open the Processing Monitor page and run a simulation for a battery or quote email to inspect the generated draft payload.
5. Open the AI Settings page and save a no-op model route edit to confirm the settings endpoint remains wired.
