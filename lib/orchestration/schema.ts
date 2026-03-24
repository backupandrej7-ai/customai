import { z } from "zod";

export const evidenceLocationSchema = z.object({
  page: z.number().optional(),
  sheet: z.string().optional(),
  row: z.number().optional(),
  paragraph: z.number().optional(),
  section: z.string().optional(),
  chunkIndex: z.number().optional()
});

export const evidenceSchema = z.object({
  sourceType: z.enum([
    "email_body",
    "email_attachment",
    "knowledge_base",
    "document_chunk",
    "thread_context",
    "email_metadata",
    "processing_run",
    "rule",
    "system"
  ]),
  sourceId: z.string(),
  sourceName: z.string(),
  snippet: z.string(),
  confidence: z.number().min(0).max(1),
  location: evidenceLocationSchema.optional(),
  metadata: z.record(z.unknown()).optional()
});

export const extractedFactSchema = z.object({
  key: z.string(),
  label: z.string(),
  type: z.enum(["string", "number", "date", "boolean", "json"]),
  value: z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.record(z.unknown()),
    z.array(z.unknown()),
    z.null()
  ]),
  confidence: z.number().min(0).max(1),
  deterministic: z.boolean().default(false),
  disputed: z.boolean().default(false),
  evidence: z.array(evidenceSchema).default([])
});

export const emailUnderstandingSchema = z.object({
  summary: z.string(),
  primaryIntent: z.string(),
  secondaryIntents: z.array(z.string()).default([]),
  businessDomain: z.string(),
  customerType: z.string().default("unknown"),
  requestedAction: z.string().default("review"),
  urgency: z.enum(["low", "medium", "high", "critical"]),
  sentiment: z.enum(["positive", "neutral", "negative"]),
  complaintDetected: z.boolean().default(false),
  confidence: z.number().min(0).max(1),
  reasons: z.array(z.string()).default([])
});

export const attachmentUnderstandingSchema = z.object({
  attachmentId: z.string(),
  summary: z.string(),
  documentType: z.string(),
  keyFacts: z.array(extractedFactSchema).default([]),
  evidence: z.array(evidenceSchema).default([])
});

export const knowledgeAnswerSchema = z.object({
  answer: z.string(),
  confidence: z.number().min(0).max(1),
  citations: z.array(evidenceSchema).default([])
});

export const actionPlanSchema = z.object({
  type: z.string(),
  title: z.string(),
  params: z.record(z.unknown()).default({}),
  reason: z.string(),
  evidence: z.array(evidenceSchema).default([]),
  confidence: z.number().min(0).max(1),
  executionModeSuggestion: z.enum(["SIMULATE", "AUTO_EXECUTE", "REQUIRE_APPROVAL"])
});

export const ruleConditionEvaluationSchema = z.object({
  conditionId: z.string(),
  field: z.string(),
  matched: z.boolean(),
  reason: z.string(),
  actualValues: z.array(z.union([z.string(), z.number(), z.boolean()])),
  evidenceCount: z.number().int().min(0)
});

export const ruleEvaluationSchema = z.object({
  ruleId: z.string().optional(),
  ruleName: z.string(),
  ruleMatched: z.boolean(),
  shouldAct: z.boolean(),
  shouldExtract: z.boolean(),
  evidenceSufficient: z.boolean(),
  outcome: z.enum(["ACTION", "EXTRACTION_ONLY", "NO_ACTION", "NO_EXTRACTION", "UNCERTAIN"]),
  reasons: z.array(z.string()).default([]),
  missingEvidence: z.array(z.string()).default([]),
  ambiguityWarnings: z.array(z.string()).default([]),
  evaluationConfidence: z.number().min(0).max(1),
  matchedConditions: z.array(ruleConditionEvaluationSchema).default([]),
  failedConditions: z.array(ruleConditionEvaluationSchema).default([]),
  noActionConditions: z
    .array(
      z.object({
        id: z.string(),
        description: z.string(),
        triggered: z.boolean(),
        reasonCode: z.string(),
        evidenceCount: z.number().int().min(0)
      })
    )
    .default([]),
  actionEligibility: z
    .array(
      z.object({
        actionId: z.string(),
        actionType: z.string(),
        eligible: z.boolean(),
        reason: z.string(),
        evidenceCount: z.number().int().min(0)
      })
    )
    .default([]),
  extractionEligibility: z
    .array(
      z.object({
        targetKey: z.string(),
        eligible: z.boolean(),
        reason: z.string()
      })
    )
    .default([])
});

export const stageTraceSchema = z.object({
  stage: z.enum([
    "ingestion",
    "email_understanding",
    "attachment_understanding",
    "fact_extraction",
    "rule_matching",
    "retrieval",
    "document_extraction",
    "planning",
    "risk",
    "approval",
    "execution"
  ]),
  status: z.enum(["COMPLETED", "SKIPPED", "FAILED"]),
  summary: z.string(),
  startedAt: z.string(),
  completedAt: z.string(),
  data: z.record(z.unknown()).optional()
});
