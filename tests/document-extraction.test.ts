import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { ExtractedDatasetMode } from "@prisma/client";
import { prisma } from "@/lib/db";
import { parseNaturalLanguageRule } from "@/lib/rules/rule-parser-service";
import { defaultDocumentExtractionConfig, StructuredRule, structuredRuleSchema } from "@/lib/rules/schema";
import { buildDocumentExtractionPlans } from "@/lib/extractions/document-extraction-service";
import { buildExtractedRowsCsv } from "@/lib/extractions/csv-service";
import { syncExtractedRowsForRule } from "@/lib/extractions/repository";
import type { NormalizedEmailRecord } from "@/types/orchestration";

const originalOpenRouterKey = process.env.OPENROUTER_API_KEY;
const restores: Array<() => void> = [];

afterEach(() => {
  process.env.OPENROUTER_API_KEY = originalOpenRouterKey;

  while (restores.length > 0) {
    restores.pop()?.();
  }
});

function mockMethod<T extends object, K extends keyof T>(target: T, key: K, replacement: T[K]) {
  const original = target[key];
  restores.push(() => {
    target[key] = original;
  });
  target[key] = replacement;
}

function makeNormalizedEmail(attachmentText: string): NormalizedEmailRecord {
  return {
    processingKey: "processing-key",
    workspaceId: "workspace-1",
    emailProfileId: "profile-1",
    emailMessageId: "message-1",
    threadExternalId: "thread-1",
    subject: "Invoice attached",
    fromAddress: "billing@example.com",
    toAddresses: ["ops@supreme.com"],
    ccAddresses: [],
    labels: [],
    bodyText: "Please see the attached file.",
    receivedAt: new Date("2026-03-18T10:00:00.000Z").toISOString(),
    workspaceContext: {},
    profileContext: {},
    metadata: {},
    attachments: [
      {
        id: "attachment-1",
        filename: "invoice-2001.pdf",
        mimeType: "application/pdf",
        sizeBytes: attachmentText.length,
        extractedText: attachmentText,
        documentType: "invoice",
        metadata: {}
      }
    ],
    threadContext: [],
    snapshot: {}
  };
}

function makeExtractionRule(overrides?: Partial<StructuredRule>): StructuredRule {
  return structuredRuleSchema.parse({
    schemaVersion: "supreme-ai.rule.v1",
    name: "Invoice dataset",
    originalRuleText: "From attached invoices, extract invoice number, invoice date, total amount, and company name.",
    trigger: {
      event: "email.received",
      emailProfileIds: [],
      runMode: "LIVE"
    },
    enabled: true,
    dryRunOnly: false,
    priority: 100,
    sourcesToInspect: ["attachments.text"],
    conditions: [],
    ...defaultDocumentExtractionConfig,
    requiresDocumentExtraction: true,
    documentExtraction: {
      enabled: true,
      mode: "single_record",
      documentTypes: ["invoice"],
      outputDatasetKey: "invoice_extract",
      conditions: {
        attachmentKeywords: ["invoice"],
        requiresAttachments: true,
        overdueOnly: false
      },
      fields: [
        {
          id: "invoice-number",
          key: "invoice_number",
          label: "Invoice number",
          instructions: "Extract the invoice number.",
          outputType: "string",
          required: false
        },
        {
          id: "invoice-date",
          key: "invoice_date",
          label: "Invoice date",
          instructions: "Extract the invoice date.",
          outputType: "date",
          required: false
        },
        {
          id: "total-amount",
          key: "total_amount",
          label: "Total amount",
          instructions: "Extract the total amount.",
          outputType: "number",
          required: false
        },
        {
          id: "company-name",
          key: "company_name",
          label: "Company name",
          instructions: "Extract the company name.",
          outputType: "string",
          required: false
        }
      ]
    },
    extractionTasks: [],
    actions: [],
    riskLevel: "LOW",
    approvalRequired: false,
    parsedConfidence: 0.9,
    conflictHints: [],
    safetyNotes: [],
    testCases: [],
    ...overrides
  });
}

test("rule parser recognizes explicit document extraction rules", async () => {
  delete process.env.OPENROUTER_API_KEY;

  const parsed = await parseNaturalLanguageRule({
    workspaceId: "workspace-1",
    naturalLanguage:
      "From attached invoices, extract invoice number, invoice date, total amount, and company name."
  });

  assert.equal(parsed.structuredRule.requiresDocumentExtraction, true);
  assert.equal(parsed.structuredRule.documentExtraction.enabled, true);
  assert.equal(parsed.structuredRule.documentExtraction.mode, "single_record");
  assert.ok(parsed.structuredRule.documentExtraction.documentTypes.includes("invoice"));
  assert.deepEqual(
    parsed.structuredRule.documentExtraction.fields.map((field) => field.key),
    ["invoice_number", "invoice_date", "total_amount", "company_name"]
  );
});

test("rule parser does not mark ordinary label rules as document extraction rules", async () => {
  delete process.env.OPENROUTER_API_KEY;

  const parsed = await parseNaturalLanguageRule({
    workspaceId: "workspace-1",
    naturalLanguage: "Label urgent customer emails with Support/Urgent."
  });

  assert.equal(parsed.structuredRule.requiresDocumentExtraction, false);
  assert.equal(parsed.structuredRule.documentExtraction.enabled, false);
});

test("rule parser encodes conservative no-extraction behavior from natural language", async () => {
  delete process.env.OPENROUTER_API_KEY;

  const parsed = await parseNaturalLanguageRule({
    workspaceId: "workspace-1",
    naturalLanguage:
      "If a message is from finance@vendor.com but contains no attachment, do not extract anything."
  });

  assert.equal(parsed.structuredRule.decisionPolicy.preferNoAction, true);
  assert.ok(parsed.structuredRule.noActionConditions.length >= 1);
  assert.ok(parsed.structuredRule.actionsForbidden.includes("EXTRACT_FACTS"));
});

test("document extraction returns a structured row only for requested fields that exist", async () => {
  const plans = await buildDocumentExtractionPlans({
    workspaceId: "workspace-1",
    email: makeNormalizedEmail(
      "Invoice Number: INV-2001\nInvoice Date: 2026-03-18\nTotal Amount: EUR 1450\nCompany Name: Example Parts Ltd"
    ),
    matchedRules: [
      {
        ruleId: "rule-1",
        ruleName: "Invoice dataset",
        rule: makeExtractionRule()
      }
    ]
  });

  assert.equal(plans.length, 1);
  assert.equal(plans[0]?.rows.length, 1);
  assert.equal(plans[0]?.rows[0]?.fields.invoice_number, "INV-2001");
  assert.equal(plans[0]?.rows[0]?.fields.invoice_date, "2026-03-18");
  assert.equal(plans[0]?.rows[0]?.fields.total_amount, 1450);
  assert.equal(plans[0]?.rows[0]?.fields.company_name, "Example Parts Ltd");
});

test("document extraction leaves missing fields blank and fabricates no row when nothing requested is present", async () => {
  const partialPlans = await buildDocumentExtractionPlans({
    workspaceId: "workspace-1",
    email: makeNormalizedEmail("Invoice Number: INV-3001\nTotal Amount: EUR 880"),
    matchedRules: [
      {
        ruleId: "rule-1",
        ruleName: "Invoice dataset",
        rule: makeExtractionRule()
      }
    ]
  });

  assert.equal(partialPlans[0]?.rows.length, 1);
  assert.equal(partialPlans[0]?.rows[0]?.fields.company_name, null);
  assert.equal(partialPlans[0]?.rows[0]?.fields.invoice_date, null);

  const emptyPlans = await buildDocumentExtractionPlans({
    workspaceId: "workspace-1",
    email: makeNormalizedEmail("Reference memo without the requested invoice fields."),
    matchedRules: [
      {
        ruleId: "rule-1",
        ruleName: "Invoice dataset",
        rule: makeExtractionRule()
      }
    ]
  });

  assert.equal(emptyPlans[0]?.rows.length, 0);
});

test("spreadsheet-style extraction can create multiple rows", async () => {
  const plans = await buildDocumentExtractionPlans({
    workspaceId: "workspace-1",
    email: {
      ...makeNormalizedEmail(
        "Employee Name | Project Name | Deadline\nAlice Brown | Atlas | 2026-03-20\nBob Stone | Beacon | 2026-03-25"
      ),
      attachments: [
        {
          id: "attachment-2",
          filename: "deadlines.xlsx",
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          sizeBytes: 128,
          extractedText:
            "Employee Name | Project Name | Deadline\nAlice Brown | Atlas | 2026-03-20\nBob Stone | Beacon | 2026-03-25",
          documentType: "spreadsheet",
          metadata: {}
        }
      ]
    },
    matchedRules: [
      {
        ruleId: "rule-2",
        ruleName: "Deadline dataset",
        rule: {
          ...makeExtractionRule({
            name: "Deadline dataset",
            sourcesToInspect: ["attachments.tables"],
            documentExtraction: {
              enabled: true,
              mode: "multi_row",
              documentTypes: ["spreadsheet"],
              outputDatasetKey: "deadline_extract",
              conditions: {
                attachmentKeywords: ["deadline"],
                requiresAttachments: true,
                overdueOnly: false
              },
              fields: [
                {
                  id: "employee-name",
                  key: "employee_name",
                  label: "Employee Name",
                  instructions: "Extract the employee name.",
                  outputType: "string",
                  required: false
                },
                {
                  id: "project-name",
                  key: "project_name",
                  label: "Project Name",
                  instructions: "Extract the project name.",
                  outputType: "string",
                  required: false
                },
                {
                  id: "deadline",
                  key: "deadline",
                  label: "Deadline",
                  instructions: "Extract the deadline date.",
                  outputType: "date",
                  required: false
                }
              ]
            }
          }),
          requiresDocumentExtraction: true
        }
      }
    ]
  });

  assert.equal(plans[0]?.rows.length, 2);
  assert.equal(plans[0]?.rows[0]?.fields.employee_name, "Alice Brown");
  assert.equal(plans[0]?.rows[1]?.fields.project_name, "Beacon");
});

test("extracted rows persistence syncs rows by dataset and dedupe key", async () => {
  let deletedWhere: unknown;
  const upsertedRows: Array<Record<string, unknown>> = [];

  mockMethod(
    prisma as unknown as Record<string, unknown>,
    "$transaction" as never,
    (async (callback: (tx: Record<string, unknown>) => unknown) =>
      callback({
        extractedDataset: {
          upsert: async () => ({
            id: "dataset-1"
          }),
          findUniqueOrThrow: async () => ({
            id: "dataset-1",
            ruleId: "rule-1",
            datasetKey: "invoice_extract",
            title: "Invoice extracted data",
            mode: "SINGLE_RECORD",
            columns: [],
            createdAt: new Date(),
            updatedAt: new Date(),
            rule: {
              id: "rule-1",
              name: "Invoice dataset"
            },
            rows: [],
            _count: {
              rows: 0
            }
          })
        },
        extractedDataRow: {
          deleteMany: async ({ where }: { where: unknown }) => {
            deletedWhere = where;
            return { count: 0 };
          },
          upsert: async ({ create }: { create: Record<string, unknown> }) => {
            upsertedRows.push(create);
            return create;
          }
        }
      })) as never
  );

  await syncExtractedRowsForRule({
    workspaceId: "workspace-1",
    ruleId: "rule-1",
    processingRunId: "run-1",
    emailProfileId: "profile-1",
    emailMessageId: "message-1",
    datasetKey: "invoice_extract",
    title: "Invoice extracted data",
    mode: ExtractedDatasetMode.SINGLE_RECORD,
    columns: [
      {
        key: "invoice_number",
        label: "Invoice number",
        outputType: "string"
      }
    ],
    rows: [
      {
        rowIndex: 0,
        dedupeKey: "dedupe-1",
        emailAttachmentId: "attachment-1",
        sourceFilename: "invoice-1.pdf",
        emailSubject: "Invoice attached",
        senderAddress: "billing@example.com",
        fields: {
          invoice_number: "INV-1"
        }
      }
    ]
  });

  assert.ok(deletedWhere);
  assert.equal(upsertedRows.length, 1);
  assert.equal(upsertedRows[0]?.dedupeKey, "dedupe-1");
});

test("CSV export includes metadata columns and extracted fields", () => {
  const csv = buildExtractedRowsCsv([
    {
      id: "row-1",
      datasetId: "dataset-1",
      workspaceId: "workspace-1",
      ruleId: "rule-1",
      processingRunId: "run-1",
      emailProfileId: "profile-1",
      emailMessageId: "message-1",
      emailAttachmentId: "attachment-1",
      documentId: null,
      dedupeKey: "dedupe-1",
      rowIndex: 0,
      extractedAt: new Date("2026-03-18T10:00:00.000Z"),
      sourceFilename: "invoice-1.pdf",
      emailSubject: "Invoice attached",
      senderAddress: "billing@example.com",
      fields: {
        invoice_number: "INV-1",
        total_amount: 1450
      },
      evidence: null,
      confidence: 0.92,
      createdAt: new Date(),
      updatedAt: new Date(),
      dataset: {
        id: "dataset-1",
        workspaceId: "workspace-1",
        ruleId: "rule-1",
        datasetKey: "invoice_extract",
        title: "Invoice extracted data",
        mode: "SINGLE_RECORD",
        columns: null,
        createdAt: new Date(),
        updatedAt: new Date()
      },
      rule: {
        id: "rule-1",
        workspaceId: "workspace-1",
        createdById: "user-1",
        name: "Invoice dataset",
        naturalLanguage: "",
        description: null,
        status: "ACTIVE",
        mode: "AUTO_DRAFT",
        priority: 100,
        riskLevel: "LOW",
        approvalRequired: false,
        conflictState: "NONE",
        ambiguityWarnings: null,
        createdAt: new Date(),
        updatedAt: new Date()
      },
      emailProfile: {
        id: "profile-1",
        workspaceId: "workspace-1",
        createdById: "user-1",
        provider: "GMAIL",
        status: "ACTIVE",
        emailAddress: "ops@supreme.com",
        displayName: null,
        externalAccountId: null,
        oauthScopes: null,
        syncCursor: null,
        settings: null,
        lastSyncedAt: null,
        createdAt: new Date(),
        updatedAt: new Date()
      },
      emailMessage: {
        id: "message-1",
        workspaceId: "workspace-1",
        emailProfileId: "profile-1",
        externalId: "external-1",
        threadExternalId: "thread-1",
        subject: "Invoice attached",
        snippet: null,
        bodyText: null,
        bodyHtml: null,
        fromAddress: "billing@example.com",
        toAddresses: [],
        ccAddresses: null,
        bccAddresses: null,
        labels: null,
        metadata: null,
        normalizedSnapshot: null,
        receivedAt: new Date(),
        processingState: "PROCESSED",
        createdAt: new Date(),
        updatedAt: new Date()
      }
    }
  ] as never);

  assert.ok(csv.includes("Extraction Date"));
  assert.ok(csv.includes("Email Account"));
  assert.ok(csv.includes("invoice_number"));
  assert.ok(csv.includes("INV-1"));
});
