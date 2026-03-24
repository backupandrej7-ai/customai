import { z } from "zod";

export const ruleSourceSchema = z.enum([
  "email.subject",
  "email.body",
  "email.metadata",
  "attachments.text",
  "attachments.tables",
  "knowledge_base",
  "thread.history"
]);

export const ruleConditionFieldSchema = z.enum([
  "email.subject",
  "email.body",
  "email.sender",
  "email.from_domain",
  "email.to",
  "email.cc",
  "email.labels",
  "email.has_attachments",
  "attachment.mimeType",
  "attachment.filename",
  "attachment.extension",
  "attachment.document_type",
  "attachment.text",
  "attachment.count",
  "document.semantic_match",
  "fact.amount",
  "fact.currency",
  "fact.date",
  "fact.intent",
  "fact.sentiment",
  "fact.entity",
  "thread.summary",
  "thread.follow_up_detected",
  "thread.repeated_issue_detected",
  "thread.already_handled"
]);

export const ruleConditionOperatorSchema = z.enum([
  "contains",
  "not_contains",
  "equals",
  "not_equals",
  "greater_than",
  "greater_than_or_equal",
  "less_than",
  "less_than_or_equal",
  "within_days",
  "in_list",
  "exists"
]);

export const ruleActionTypeSchema = z.enum([
  "APPLY_LABEL",
  "REMOVE_LABEL",
  "MARK_READ",
  "MARK_UNREAD",
  "ARCHIVE",
  "CREATE_DRAFT",
  "REPLY",
  "REPLY_ALL",
  "FORWARD",
  "ESCALATE",
  "NOTIFY",
  "EXTRACT_FACTS",
  "SUMMARIZE",
  "CREATE_TASK",
  "ANSWER_WITH_KNOWLEDGE",
  "REQUEST_APPROVAL"
]);

export const ruleIntentCategorySchema = z.enum([
  "EXTRACTION",
  "LABELING",
  "ROUTING",
  "REPLY",
  "APPROVAL",
  "NO_ACTION",
  "KNOWLEDGE",
  "THREAD_MANAGEMENT",
  "MIXED",
  "OTHER"
]);

export const evidenceRequirementSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(3),
  source: z.enum([
    "email",
    "thread",
    "attachment",
    "document",
    "spreadsheet",
    "knowledge_base",
    "fact",
    "metadata"
  ]),
  requiredFor: z.enum(["MATCH", "EXTRACTION", "ACTION", "REPLY"]).default("MATCH"),
  mustBePresent: z.boolean().default(true),
  fieldKeys: z.array(z.string().min(1)).default([]),
  minCount: z.number().int().min(1).default(1),
  missingBehavior: z
    .enum(["NO_ACTION", "NO_EXTRACTION", "RETURN_NULL", "REQUIRE_APPROVAL", "WARN"])
    .default("NO_ACTION")
});

export const extractionTaskSchema = z.object({
  id: z.string().min(1),
  target: z.string().min(1),
  instructions: z.string().min(3),
  outputType: z.enum(["string", "number", "date", "boolean", "table", "json"]),
  required: z.boolean().default(true)
});

export const extractionTargetSchema = z.object({
  id: z.string().min(1),
  key: z.string().min(1),
  label: z.string().min(1),
  outputType: z.enum(["string", "number", "date", "boolean", "table", "json"]),
  required: z.boolean().default(false),
  nullWhenMissing: z.boolean().default(true),
  evidenceRequired: z.boolean().default(true),
  sourceHints: z.array(ruleSourceSchema).default([])
});

export const documentExtractionFieldSchema = z.object({
  id: z.string().min(1),
  key: z.string().min(1),
  label: z.string().min(1),
  instructions: z.string().min(3),
  outputType: z.enum(["string", "number", "date", "boolean", "json"]),
  required: z.boolean().default(false)
});

export const documentExtractionSchema = z.object({
  enabled: z.boolean().default(false),
  mode: z.enum(["single_record", "multi_row", "inferred"]).default("inferred"),
  documentTypes: z.array(z.string().min(1)).default([]),
  fields: z.array(documentExtractionFieldSchema).default([]),
  outputDatasetKey: z.string().min(1).optional(),
  conditions: z
    .object({
      attachmentKeywords: z.array(z.string().min(1)).default([]),
      requiresAttachments: z.boolean().default(true),
      overdueOnly: z.boolean().default(false)
    })
    .default({
      attachmentKeywords: [],
      requiresAttachments: true,
      overdueOnly: false
    })
});

export const defaultDocumentExtractionConfig = {
  requiresDocumentExtraction: false,
  documentExtraction: {
    enabled: false,
    mode: "inferred" as const,
    documentTypes: [],
    fields: [],
    conditions: {
      attachmentKeywords: [],
      requiresAttachments: true,
      overdueOnly: false
    }
  }
};

export const ruleConditionSchema = z.object({
  id: z.string().min(1),
  field: ruleConditionFieldSchema,
  operator: ruleConditionOperatorSchema,
  value: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]).optional(),
  caseSensitive: z.boolean().default(false),
  confidenceThreshold: z.number().min(0).max(1).default(0.65)
});

export const noActionConditionSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(3),
  reasonCode: z.enum([
    "RULE_NOT_MATCHED",
    "INSUFFICIENT_EVIDENCE",
    "MISSING_FIELDS",
    "WRONG_FILE_TYPE",
    "THREAD_ALREADY_HANDLED",
    "FORBIDDEN_ACTION",
    "AMBIGUOUS_RULE",
    "NEGATIVE_INSTRUCTION"
  ]),
  conditions: z.array(ruleConditionSchema).default([])
});

export const actionConfigSchema = z.object({
  id: z.string().min(1),
  type: ruleActionTypeSchema,
  config: z.record(z.union([z.string(), z.number(), z.boolean(), z.array(z.string())])),
  humanApprovalRequired: z.boolean().default(true)
});

export const parsedIntentSchema = z.object({
  category: ruleIntentCategorySchema.default("OTHER"),
  summary: z.string().default(""),
  goals: z.array(z.string().min(1)).default([]),
  conditional: z.boolean().default(true),
  negativeInstructions: z.array(z.string().min(1)).default([]),
  mixedBehavior: z.boolean().default(false)
});

export const appliesToSchema = z.object({
  scope: z
    .array(
      z.enum([
        "email",
        "thread",
        "attachment",
        "document",
        "spreadsheet_row",
        "knowledge_base",
        "metadata"
      ])
    )
    .default(["email"]),
  profileScoped: z.boolean().default(false),
  threadAware: z.boolean().default(false),
  attachmentRequired: z.boolean().default(false),
  documentRequired: z.boolean().default(false),
  attachmentTypes: z.array(z.string().min(1)).default([]),
  senderEmails: z.array(z.string().email()).default([]),
  senderDomains: z.array(z.string().min(1)).default([])
});

export const decisionPolicySchema = z.object({
  defaultOutcome: z.enum(["NO_ACTION", "EXTRACT_ONLY", "ACT_IF_MATCHED"]).default("NO_ACTION"),
  onAmbiguity: z.enum(["NO_ACTION", "REQUIRE_APPROVAL", "WARN"]).default("NO_ACTION"),
  onMissingEvidence: z
    .enum(["NO_ACTION", "NO_EXTRACTION", "RETURN_NULL", "REQUIRE_APPROVAL"])
    .default("NO_ACTION"),
  minActionEvidenceCount: z.number().int().min(0).default(1),
  minExtractionEvidenceCount: z.number().int().min(0).default(1),
  preferNoAction: z.boolean().default(true),
  markUncertainBelowConfidence: z.number().min(0).max(1).default(0.55)
});

export const rulePreviewSchema = z.object({
  summary: z.string().default(""),
  when: z.array(z.string().min(1)).default([]),
  extract: z.array(z.string().min(1)).default([]),
  actions: z.array(z.string().min(1)).default([]),
  avoid: z.array(z.string().min(1)).default([])
});

export const structuredRuleSchema = z.object({
  schemaVersion: z.literal("supreme-ai.rule.v1"),
  name: z.string().min(3).max(140),
  originalRuleText: z.string().min(3).optional(),
  description: z.string().max(500).optional(),
  trigger: z.object({
    event: z.enum(["email.received", "email.thread_updated", "manual.simulation"]),
    emailProfileIds: z.array(z.string()).default([]),
    runMode: z.enum(["SIMULATION", "LIVE", "SANDBOX"]).default("SIMULATION")
  }),
  enabled: z.boolean().default(true),
  dryRunOnly: z.boolean().default(false),
  priority: z.number().int().min(1).max(1000).default(100),
  parsedIntent: parsedIntentSchema.default({
    category: "OTHER",
    summary: "",
    goals: [],
    conditional: true,
    negativeInstructions: [],
    mixedBehavior: false
  }),
  appliesTo: appliesToSchema.default({
    scope: ["email"],
    profileScoped: false,
    threadAware: false,
    attachmentRequired: false,
    documentRequired: false,
    attachmentTypes: [],
    senderEmails: [],
    senderDomains: []
  }),
  sourcesToInspect: z.array(ruleSourceSchema).min(1),
  conditions: z.array(ruleConditionSchema).default([]),
  requiredEvidence: z.array(evidenceRequirementSchema).default([]),
  extractionTargets: z.array(extractionTargetSchema).default([]),
  requiresDocumentExtraction: z.boolean().optional().default(false),
  documentExtraction: documentExtractionSchema.default({
    enabled: false,
    mode: "inferred",
    documentTypes: [],
    fields: [],
    conditions: {
      attachmentKeywords: [],
      requiresAttachments: true,
      overdueOnly: false
    }
  }),
  extractionTasks: z.array(extractionTaskSchema).default([]),
  actionsAllowed: z.array(ruleActionTypeSchema).default([]),
  actionsRequired: z.array(ruleActionTypeSchema).default([]),
  actionsForbidden: z.array(ruleActionTypeSchema).default([]),
  actions: z.array(actionConfigSchema).default([]),
  decisionPolicy: decisionPolicySchema.default({
    defaultOutcome: "NO_ACTION",
    onAmbiguity: "NO_ACTION",
    onMissingEvidence: "NO_ACTION",
    minActionEvidenceCount: 1,
    minExtractionEvidenceCount: 1,
    preferNoAction: true,
    markUncertainBelowConfidence: 0.55
  }),
  noActionConditions: z.array(noActionConditionSchema).default([]),
  riskLevel: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("MEDIUM"),
  approvalRequired: z.boolean().default(true),
  parsedConfidence: z.number().min(0).max(1).default(0.8),
  ambiguityWarnings: z.array(z.string()).default([]),
  conflictHints: z.array(z.string()).default([]),
  safetyNotes: z.array(z.string()).default([]),
  rulePreview: rulePreviewSchema.default({
    summary: "",
    when: [],
    extract: [],
    actions: [],
    avoid: []
  }),
  testCases: z
    .array(
      z.object({
        name: z.string(),
        expectedOutcome: z.string(),
        sampleInputSummary: z.string()
      })
    )
    .default([])
});

export type StructuredRule = z.infer<typeof structuredRuleSchema>;
