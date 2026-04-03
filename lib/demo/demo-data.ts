import { defaultDocumentExtractionConfig, StructuredRule, structuredRuleSchema } from "@/lib/rules/schema";

export const demoWorkspace = {
  id: "demo-workspace",
  slug: "supreme-ai-demo",
  name: "Supreme AI Demo Workspace"
};

export const hiddenRulesPageDemoRuleNames = new Set([
  "High-value invoice review",
  "Urgent contract expiry",
  "VIP complaint escalation",
  "Overdue spreadsheet summary",
  "Battery shipping knowledge reply",
  "Quote request draft"
]);

export const demoStructuredRules: StructuredRule[] = [
  structuredRuleSchema.parse({
    schemaVersion: "supreme-ai.rule.v1",
    name: "Finance invoice review",
    originalRuleText: "Finance invoice review",
    trigger: {
      event: "email.received",
      emailProfileIds: [],
      runMode: "LIVE"
    },
    enabled: true,
    dryRunOnly: false,
    priority: 25,
    sourcesToInspect: ["email.subject", "email.body", "attachments.text"],
    conditions: [
      {
        id: "contains-invoice",
        field: "email.body",
        operator: "contains",
        value: "invoice",
        caseSensitive: false,
        confidenceThreshold: 0.7
      },
      {
        id: "amount-threshold",
        field: "fact.amount",
        operator: "greater_than",
        value: 500,
        caseSensitive: false,
        confidenceThreshold: 0.7
      }
    ],
    ...defaultDocumentExtractionConfig,
    extractionTasks: [
      {
        id: "extract-invoice-amount",
        target: "invoice_amount",
        instructions: "Extract the invoice amount and currency from the email or attachment.",
        outputType: "number",
        required: true
      }
    ],
    actions: [
      {
        id: "apply-finance-label",
        type: "APPLY_LABEL",
        config: {
          label: "Finance/Review"
        },
        humanApprovalRequired: false
      },
      {
        id: "notify-owner",
        type: "NOTIFY",
        config: {
          channel: "dashboard",
          severity: "medium"
        },
        humanApprovalRequired: false
      }
    ],
    riskLevel: "MEDIUM",
    approvalRequired: true,
    parsedConfidence: 0.86,
    conflictHints: [],
    safetyNotes: ["Do not pay or forward invoices automatically."],
    testCases: []
  }),
  structuredRuleSchema.parse({
    schemaVersion: "supreme-ai.rule.v1",
    name: "Urgent contract expiry",
    originalRuleText: "Urgent contract expiry",
    trigger: {
      event: "email.received",
      emailProfileIds: [],
      runMode: "LIVE"
    },
    enabled: true,
    dryRunOnly: false,
    priority: 20,
    sourcesToInspect: ["email.body", "attachments.text"],
    conditions: [
      {
        id: "pdf-attachment",
        field: "attachment.mimeType",
        operator: "equals",
        value: "application/pdf",
        caseSensitive: false,
        confidenceThreshold: 0.75
      },
      {
        id: "expiry-window",
        field: "fact.date",
        operator: "within_days",
        value: 30,
        caseSensitive: false,
        confidenceThreshold: 0.65
      }
    ],
    ...defaultDocumentExtractionConfig,
    extractionTasks: [
      {
        id: "extract-contract-expiry",
        target: "contract_expiry_date",
        instructions: "Find the contract expiration date in the PDF.",
        outputType: "date",
        required: true
      }
    ],
    actions: [
      {
        id: "urgent-label",
        type: "APPLY_LABEL",
        config: {
          label: "Contracts/Urgent"
        },
        humanApprovalRequired: false
      }
    ],
    riskLevel: "MEDIUM",
    approvalRequired: false,
    parsedConfidence: 0.84,
    conflictHints: [],
    safetyNotes: [],
    testCases: []
  })
];

export const demoKnowledgeChunks = [
  {
    documentId: "doc-demo-battery",
    title: "Battery Shipping Restrictions",
    content:
      "Lithium batteries require declaration and may be prohibited on some low-cost shipping lanes. Air cargo restrictions vary by carrier. Always cite the compliance policy before drafting a reply.",
    pageStart: 2
  },
  {
    documentId: "doc-demo-pricing",
    title: "2026 Moving Price Matrix",
    content:
      "Berlin to Warsaw standard move starts at 1450 EUR. Packing service adds 240 EUR. Express scheduling adds 15 percent.",
    sheetName: "Prices",
    rowStart: 4
  }
];
