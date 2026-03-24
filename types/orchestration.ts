import { RiskLevel, RuleMode } from "@/types/domain";

export type EvidenceSourceType =
  | "email_body"
  | "email_attachment"
  | "knowledge_base"
  | "document_chunk"
  | "thread_context"
  | "email_metadata"
  | "processing_run"
  | "rule"
  | "system";

export interface EvidenceLocation {
  page?: number;
  sheet?: string;
  row?: number;
  paragraph?: number;
  section?: string;
  chunkIndex?: number;
}

export interface EvidenceRecord {
  sourceType: EvidenceSourceType;
  sourceId: string;
  sourceName: string;
  snippet: string;
  confidence: number;
  location?: EvidenceLocation;
  metadata?: Record<string, unknown>;
}

export interface NormalizedAttachmentRecord {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  documentId?: string;
  extractedText: string;
  documentType: string;
  metadata: Record<string, unknown>;
}

export interface ThreadMessageRecord {
  id: string;
  fromAddress: string;
  subject?: string;
  snippet?: string;
  receivedAt: string;
}

export interface ThreadAnalysisRecord {
  messageCount: number;
  priorMessageCount: number;
  followUpDetected: boolean;
  repeatedIssueDetected: boolean;
  alreadyHandled: boolean;
  summary: string;
}

export interface NormalizedEmailRecord {
  processingKey: string;
  workspaceId: string;
  emailProfileId: string;
  emailMessageId: string;
  threadExternalId: string;
  subject: string;
  fromAddress: string;
  toAddresses: string[];
  ccAddresses: string[];
  labels: string[];
  bodyText: string;
  bodyHtml?: string;
  htmlDerivedText?: string;
  receivedAt: string;
  workspaceContext: Record<string, unknown>;
  profileContext: Record<string, unknown>;
  metadata: Record<string, unknown>;
  attachments: NormalizedAttachmentRecord[];
  threadContext: ThreadMessageRecord[];
  snapshot: Record<string, unknown>;
}

export interface ExtractedFactRecord {
  key: string;
  label: string;
  type: "string" | "number" | "date" | "boolean" | "json";
  value: string | number | boolean | Record<string, unknown> | Array<unknown> | null;
  confidence: number;
  deterministic: boolean;
  disputed: boolean;
  evidence: EvidenceRecord[];
}

export interface EmailUnderstandingRecord {
  summary: string;
  primaryIntent: string;
  secondaryIntents: string[];
  businessDomain: string;
  customerType: string;
  requestedAction: string;
  urgency: "low" | "medium" | "high" | "critical";
  sentiment: "positive" | "neutral" | "negative";
  complaintDetected: boolean;
  confidence: number;
  reasons: string[];
}

export interface AttachmentUnderstandingRecord {
  attachmentId: string;
  summary: string;
  documentType: string;
  keyFacts: ExtractedFactRecord[];
  evidence: EvidenceRecord[];
}

export interface MatchedRuleRecord {
  ruleId: string;
  ruleName: string;
  mode: RuleMode;
  priority: number;
  riskLevel: RiskLevel;
  approvalRequired: boolean;
  whyMatched: string;
  warnings: string[];
  actions: string[];
  outcome?: "ACTION" | "EXTRACTION_ONLY" | "NO_ACTION" | "NO_EXTRACTION" | "UNCERTAIN";
  shouldAct?: boolean;
  shouldExtract?: boolean;
  missingEvidence?: string[];
  ambiguityWarnings?: string[];
}

export interface RuleConditionEvaluationRecord {
  conditionId: string;
  field: string;
  matched: boolean;
  reason: string;
  actualValues: Array<string | number | boolean>;
  evidenceCount: number;
}

export interface RuleNoActionEvaluationRecord {
  id: string;
  description: string;
  triggered: boolean;
  reasonCode: string;
  evidenceCount: number;
}

export interface RuleActionEligibilityRecord {
  actionId: string;
  actionType: string;
  eligible: boolean;
  reason: string;
  evidenceCount: number;
}

export interface RuleExtractionEligibilityRecord {
  targetKey: string;
  eligible: boolean;
  reason: string;
}

export interface RuleEvaluationRecord {
  ruleId?: string;
  ruleName: string;
  ruleMatched: boolean;
  shouldAct: boolean;
  shouldExtract: boolean;
  evidenceSufficient: boolean;
  outcome: "ACTION" | "EXTRACTION_ONLY" | "NO_ACTION" | "NO_EXTRACTION" | "UNCERTAIN";
  reasons: string[];
  missingEvidence: string[];
  ambiguityWarnings: string[];
  evaluationConfidence: number;
  matchedConditions: RuleConditionEvaluationRecord[];
  failedConditions: RuleConditionEvaluationRecord[];
  noActionConditions: RuleNoActionEvaluationRecord[];
  actionEligibility: RuleActionEligibilityRecord[];
  extractionEligibility: RuleExtractionEligibilityRecord[];
}

export interface RetrievedContextRecord {
  sourceType: EvidenceSourceType;
  sourceId: string;
  sourceName: string;
  snippet: string;
  confidence: number;
  location?: EvidenceLocation;
  metadata?: Record<string, unknown>;
}

export interface RiskAssessmentRecord {
  score: number;
  level: RiskLevel;
  requiresApproval: boolean;
  reasons: string[];
  blockers: string[];
}

export interface OrchestrationActionRecord {
  type: string;
  title: string;
  params: Record<string, unknown>;
  reason: string;
  evidence: EvidenceRecord[];
  confidence: number;
  risk: RiskAssessmentRecord;
  executionModeSuggestion: "SIMULATE" | "AUTO_EXECUTE" | "REQUIRE_APPROVAL";
}

export interface ApprovalDecisionRecord {
  actionType: string;
  required: boolean;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "SKIPPED";
  summary: Record<string, unknown>;
}

export interface ExecutionResultRecord {
  actionType: string;
  status: "SIMULATED" | "EXECUTED" | "SKIPPED" | "FAILED";
  detail: string;
  externalRef?: string;
}

export interface DocumentExtractionSummaryRecord {
  ruleId: string;
  datasetKey: string;
  rowCount: number;
  skippedReasons: string[];
  missingFieldKeys?: string[];
  noExtractionReason?: string;
}

export interface OrchestrationStageRecord {
  stage:
    | "ingestion"
    | "email_understanding"
    | "attachment_understanding"
    | "fact_extraction"
    | "rule_matching"
    | "retrieval"
    | "document_extraction"
    | "planning"
    | "risk"
    | "approval"
    | "execution";
  status: "COMPLETED" | "SKIPPED" | "FAILED";
  summary: string;
  startedAt: string;
  completedAt: string;
  data?: Record<string, unknown>;
}

export interface OrchestrationRunResult {
  normalizedEmail: NormalizedEmailRecord;
  threadAnalysis: ThreadAnalysisRecord;
  understanding: EmailUnderstandingRecord;
  attachments: AttachmentUnderstandingRecord[];
  facts: ExtractedFactRecord[];
  matchedRules: MatchedRuleRecord[];
  ruleEvaluations: RuleEvaluationRecord[];
  retrieval: RetrievedContextRecord[];
  documentExtraction: DocumentExtractionSummaryRecord[];
  knowledgeAnswer?: {
    answer: string;
    confidence: number;
    citations: EvidenceRecord[];
  };
  actions: OrchestrationActionRecord[];
  approvals: ApprovalDecisionRecord[];
  execution: ExecutionResultRecord[];
  riskSummary: RiskAssessmentRecord;
  stageTrace: OrchestrationStageRecord[];
  warnings: string[];
  errors: string[];
  modelMetadata: Record<string, unknown>;
}
