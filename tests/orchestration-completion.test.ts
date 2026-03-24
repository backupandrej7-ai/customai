import test from "node:test";
import assert from "node:assert/strict";
import { planProcessingActions } from "@/lib/processing/action-planning-service";
import { normalizeProcessingRunResult, summarizeExtractedData } from "@/lib/processing/processing-run-view";
import { understandNormalizedEmail } from "@/lib/orchestration/email-understanding-stage";
import { executeOrchestrationActions } from "@/lib/orchestration/execution-engine";
import { defaultDocumentExtractionConfig, StructuredRule, structuredRuleSchema } from "@/lib/rules/schema";
import { evaluateRuleMatch } from "@/lib/rules/rule-matcher";
import { NormalizedEmailRecord } from "@/types/orchestration";

const originalOpenRouterKey = process.env.OPENROUTER_API_KEY;

function makeNormalizedEmail(overrides?: Partial<NormalizedEmailRecord>): NormalizedEmailRecord {
  return {
    processingKey: "processing-key",
    workspaceId: "workspace-1",
    emailProfileId: "profile-1",
    emailMessageId: "message-1",
    threadExternalId: "thread-1",
    subject: "Re: Order update",
    fromAddress: "customer@example.com",
    toAddresses: ["ops@supreme.com"],
    ccAddresses: [],
    labels: [],
    bodyText: "Following up on the issue from yesterday.",
    receivedAt: new Date().toISOString(),
    workspaceContext: {},
    profileContext: { connectedEmail: "ops@supreme.com" },
    metadata: {
      internetMessageId: "<message-1@example.com>"
    },
    attachments: [],
    threadContext: [
      {
        id: "older-1",
        fromAddress: "customer@example.com",
        subject: "Order update",
        snippet: "Can you confirm the status?",
        receivedAt: new Date(Date.now() - 86_400_000).toISOString()
      }
    ],
    snapshot: {},
    ...overrides
  };
}

test.afterEach(() => {
  process.env.OPENROUTER_API_KEY = originalOpenRouterKey;
});

test("heuristic planning preserves reply actions from structured rules", async () => {
  delete process.env.OPENROUTER_API_KEY;

  const replyRule: StructuredRule = structuredRuleSchema.parse({
    schemaVersion: "supreme-ai.rule.v1",
    name: "Reply to follow-ups",
    trigger: {
      event: "email.received",
      emailProfileIds: [],
      runMode: "LIVE"
    },
    enabled: true,
    dryRunOnly: false,
    priority: 100,
    sourcesToInspect: ["email.body", "thread.history"],
    conditions: [],
    ...defaultDocumentExtractionConfig,
    extractionTasks: [],
    actions: [
      {
        id: "reply",
        type: "REPLY",
        config: {
          includeThreadContext: true
        },
        humanApprovalRequired: true
      }
    ],
    riskLevel: "MEDIUM",
    approvalRequired: true,
    parsedConfidence: 0.9,
    conflictHints: [],
    safetyNotes: [],
    testCases: []
  });

  const planned = await planProcessingActions({
    workspaceId: "workspace-1",
    emailSummary: "Customer followed up on an open issue.",
    matchedRules: [
      {
        ruleId: "rule-1",
        rule: replyRule
      }
    ],
    extractedFacts: {},
    knowledgeItems: []
  });

  assert.equal(planned.actions.length, 1);
  assert.equal(planned.actions[0]?.type, "REPLY");
});

test("thread-aware understanding detects follow-up context", async () => {
  delete process.env.OPENROUTER_API_KEY;

  const understanding = await understandNormalizedEmail("workspace-1", makeNormalizedEmail());

  assert.ok(understanding.secondaryIntents.includes("follow_up"));
});

test("processing run normalization exposes matched rules and extracted data cleanly", () => {
  const result = normalizeProcessingRunResult({
    matchedRules: [
      {
        ruleId: "rule-1",
        ruleName: "Invoice follow-up"
      }
    ],
    facts: [
      {
        key: "invoice_amount",
        label: "Invoice amount",
        value: 4200,
        evidence: [{ sourceId: "email-1" }, { sourceId: "doc-1" }]
      }
    ],
    actions: [
      {
        type: "REPLY",
        title: "Reply with status"
      }
    ]
  });

  assert.equal(result.matchedRules[0]?.ruleName, "Invoice follow-up");
  assert.equal(result.facts[0]?.evidenceCount, 2);
  assert.equal(summarizeExtractedData(result), "invoice_amount: 4200");
});

test("reply actions execute safely in dry run mode", async () => {
  const results = await executeOrchestrationActions({
    workspaceId: "workspace-1",
    email: makeNormalizedEmail(),
    actions: [
      {
        type: "REPLY",
        title: "Reply to customer",
        params: {},
        reason: "Customer follow-up matched a reply rule.",
        evidence: [
          {
            sourceType: "email_body",
            sourceId: "message-1",
            sourceName: "Customer email",
            snippet: "Following up on the issue from yesterday.",
            confidence: 0.92
          }
        ],
        confidence: 0.92,
        risk: {
          score: 42,
          level: "MEDIUM",
          requiresApproval: false,
          reasons: [],
          blockers: []
        },
        executionModeSuggestion: "AUTO_EXECUTE"
      }
    ],
    dryRun: true
  });

  assert.equal(results.length, 1);
  assert.equal(results[0]?.actionType, "REPLY");
  assert.equal(results[0]?.status, "SIMULATED");
});

test("policy evaluation returns no_action when evidence is missing", () => {
  const noAttachmentRule = structuredRuleSchema.parse({
    schemaVersion: "supreme-ai.rule.v1",
    name: "Vendor files only",
    originalRuleText: "If a message is from finance@vendor.com but contains no attachment, do not extract anything.",
    trigger: {
      event: "email.received",
      emailProfileIds: [],
      runMode: "LIVE"
    },
    enabled: true,
    dryRunOnly: false,
    priority: 100,
    sourcesToInspect: ["email.body", "email.metadata"],
    conditions: [
      {
        id: "vendor-sender",
        field: "email.sender",
        operator: "equals",
        value: "finance@vendor.com",
        caseSensitive: false,
        confidenceThreshold: 0.8
      }
    ],
    ...defaultDocumentExtractionConfig,
    extractionTargets: [
      {
        id: "invoice-number",
        key: "invoice_number",
        label: "Invoice number",
        outputType: "string",
        required: false,
        nullWhenMissing: true,
        evidenceRequired: true,
        sourceHints: ["attachments.text"]
      }
    ],
    noActionConditions: [
      {
        id: "missing-attachment",
        description: "Skip extraction when no attachment is present.",
        reasonCode: "INSUFFICIENT_EVIDENCE",
        conditions: [
          {
            id: "attachment-absent",
            field: "email.has_attachments",
            operator: "equals",
            value: false,
            caseSensitive: false,
            confidenceThreshold: 0.8
          }
        ]
      }
    ],
    actionsAllowed: [],
    actionsRequired: [],
    actionsForbidden: ["EXTRACT_FACTS"],
    decisionPolicy: {
      defaultOutcome: "EXTRACT_ONLY",
      onAmbiguity: "NO_ACTION",
      onMissingEvidence: "NO_EXTRACTION",
      minActionEvidenceCount: 1,
      minExtractionEvidenceCount: 1,
      preferNoAction: true,
      markUncertainBelowConfidence: 0.55
    },
    actions: [],
    riskLevel: "LOW",
    approvalRequired: false,
    parsedConfidence: 0.92,
    ambiguityWarnings: [],
    conflictHints: [],
    safetyNotes: [],
    rulePreview: {
      summary: "Only extract when supporting files exist.",
      when: [],
      extract: ["Invoice number"],
      actions: [],
      avoid: ["Skip when attachments are missing."]
    },
    testCases: []
  });

  const evaluation = evaluateRuleMatch({
    rule: noAttachmentRule,
    email: {
      envelope: {
        id: "message-1",
        emailProfileId: "profile-1",
        threadExternalId: "thread-1",
        subject: "Monthly invoice",
        from: {
          email: "finance@vendor.com"
        },
        to: [{ email: "ops@supreme.com" }],
        receivedAt: new Date().toISOString(),
        labels: []
      },
      bodyText: "Please review the invoice details below.",
      attachments: [],
      metadata: {}
    },
    facts: {
      entities: {},
      amounts: [],
      dates: [],
      riskSignals: [],
      questionsAsked: []
    }
  });

  assert.equal(evaluation.ruleMatched, true);
  assert.equal(evaluation.shouldExtract, false);
  assert.equal(evaluation.outcome, "NO_EXTRACTION");
});
