import { z } from "zod";
import { structuredRuleSchema } from "@/lib/rules/schema";

export const workspaceSelectionSchema = z.object({
  workspaceId: z.string().min(1)
});

export const sampleEmailSchema = z.object({
  subject: z.string().optional(),
  from: z.string().email(),
  to: z.array(z.string().email()).default([]),
  bodyText: z.string().min(1),
  bodyHtml: z.string().optional(),
  labels: z.array(z.string()).default([]),
  metadata: z.record(z.unknown()).default({}),
  attachments: z
    .array(
      z.object({
        filename: z.string(),
        mimeType: z.string(),
        contentBase64: z.string().optional(),
        extractedText: z.string().optional()
      })
    )
    .default([])
});

export const createEmailProfileSchema = z.object({
  workspaceId: z.string().min(1),
  provider: z.enum(["GMAIL", "DEMO"]),
  emailAddress: z.string().email(),
  displayName: z.string().max(120).optional(),
  mode: z.enum(["sandbox", "live"]).default("sandbox")
});

export const createRuleSchema = z.object({
  workspaceId: z.string().min(1),
  emailProfileId: z.string().min(1).optional(),
  name: z.string().min(3).max(140),
  naturalLanguage: z.string().trim().min(1),
  mode: z
    .enum(["SUGGEST_ONLY", "AUTO_LABEL_ONLY", "AUTO_DRAFT", "FULL_AUTO_LOW_RISK"])
    .default("SUGGEST_ONLY"),
  priority: z.number().int().min(1).max(1000).default(100)
});

export const deleteRuleSchema = z.object({
  workspaceId: z.string().min(1),
  ruleId: z.string().min(1)
});

export const updateRuleSchema = createRuleSchema.partial().extend({
  status: z.enum(["DRAFT", "ACTIVE", "PAUSED", "ARCHIVED"]).optional()
});

export const simulateRuleSchema = z.object({
  workspaceId: z.string().min(1),
  emailMessageId: z.string().min(1).optional(),
  sampleEmail: sampleEmailSchema
});

export const uploadDocumentSchema = z.object({
  workspaceId: z.string().min(1),
  title: z.string().min(2),
  filename: z.string().min(1),
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().positive(),
  storageKey: z.string().min(1).optional(),
  contentBase64: z.string().optional(),
  metadata: z.record(z.unknown()).optional()
});

export const documentSearchSchema = z.object({
  workspaceId: z.string().min(1),
  query: z.string().min(3),
  limit: z.number().int().min(1).max(20).default(5),
  filters: z
    .object({
      mimeTypes: z.array(z.string()).optional(),
      sourceTypes: z.array(z.enum(["UPLOAD", "EMAIL_ATTACHMENT", "GENERATED"])).optional()
    })
    .optional()
});

export const simulateProcessingSchema = z.object({
  workspaceId: z.string().min(1),
  emailMessageId: z.string().min(1).optional(),
  sampleEmail: sampleEmailSchema.optional(),
  ruleOverride: structuredRuleSchema.optional(),
  dryRun: z.boolean().default(true)
});

export const approvalExecutionSchema = z.object({
  workspaceId: z.string().min(1),
  action: z.enum(["approve", "reject"]),
  note: z.string().max(500).optional()
});

export const approvalListSchema = z.object({
  workspaceId: z.string().min(1),
  limit: z.number().int().min(1).max(100).default(25)
});

export const processingRunsQuerySchema = z.object({
  workspaceId: z.string().min(1),
  limit: z.number().int().min(1).max(100).default(25)
});

export const extractedDataQuerySchema = z.object({
  workspaceId: z.string().min(1),
  ruleId: z.string().min(1).optional(),
  emailProfileId: z.string().min(1).optional(),
  limitDatasets: z.number().int().min(1).max(20).default(8),
  rowsPerDataset: z.number().int().min(1).max(100).default(25)
});

export const auditQuerySchema = z.object({
  workspaceId: z.string().min(1),
  entityType: z.string().optional(),
  entityId: z.string().optional(),
  limit: z.number().int().min(1).max(100).default(25)
});

export const aiSettingsSchema = z.object({
  workspaceId: z.string().min(1),
  routes: z.array(
    z.object({
      purpose: z.enum([
        "CLASSIFICATION",
        "FACT_EXTRACTION",
        "RULE_PARSING",
        "PLANNING",
        "DRAFTING",
        "DOCUMENT_QA"
      ]),
      primaryModel: z.string().min(1),
      fallbackModel: z.string().optional(),
      demoModel: z.string().optional(),
      temperature: z.number().min(0).max(1.5),
      maxTokens: z.number().int().min(128).max(16000),
      timeoutMs: z.number().int().min(1000).max(120000)
    })
  ),
  policy: z
    .object({
      autoExecute: z.boolean().default(false),
      allowAutoSend: z.boolean().default(false),
      forceApprovalForAllActions: z.boolean().default(false)
    })
    .default({
      autoExecute: false,
      allowAutoSend: false,
      forceApprovalForAllActions: false
    })
});
