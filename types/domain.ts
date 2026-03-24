export type WorkspaceRole = "OWNER" | "ADMIN" | "ANALYST" | "REVIEWER" | "MEMBER";
export type EmailProvider = "GMAIL" | "DEMO";
export type RuleStatus = "DRAFT" | "ACTIVE" | "PAUSED" | "ARCHIVED";
export type RuleMode =
  | "SUGGEST_ONLY"
  | "AUTO_LABEL_ONLY"
  | "AUTO_DRAFT"
  | "FULL_AUTO_LOW_RISK";
export type RiskLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type ProcessingMode = "SIMULATION" | "LIVE" | "SANDBOX";
export type ProcessingStatus = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
export type ActionType =
  | "APPLY_LABEL"
  | "REMOVE_LABEL"
  | "MARK_READ"
  | "MARK_UNREAD"
  | "ARCHIVE"
  | "CREATE_DRAFT"
  | "REPLY"
  | "REPLY_ALL"
  | "FORWARD"
  | "ESCALATE"
  | "NOTIFY"
  | "EXTRACT_FACTS"
  | "SUMMARIZE"
  | "CREATE_TASK"
  | "ANSWER_WITH_KNOWLEDGE"
  | "REQUEST_APPROVAL";
export type ModelPurpose =
  | "CLASSIFICATION"
  | "FACT_EXTRACTION"
  | "RULE_PARSING"
  | "PLANNING"
  | "DRAFTING"
  | "DOCUMENT_QA";

export interface EmailAddress {
  name?: string;
  email: string;
}

export interface EmailEvidenceRef {
  sourceType: "email_body" | "attachment" | "knowledge_base" | "metadata";
  sourceId: string;
  excerpt: string;
  locator?: {
    page?: number;
    sheet?: string;
    row?: number;
    column?: string;
  };
}

export interface EmailMessageEnvelope {
  id: string;
  emailProfileId: string;
  threadExternalId: string;
  subject?: string;
  from: EmailAddress;
  to: EmailAddress[];
  cc?: EmailAddress[];
  snippet?: string;
  receivedAt: string;
  labels: string[];
}

export interface EmailAttachmentDescriptor {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  documentId?: string;
  extractedText?: string;
}

export interface EmailContentRecord {
  envelope: EmailMessageEnvelope;
  bodyText?: string;
  bodyHtml?: string;
  attachments: EmailAttachmentDescriptor[];
  metadata: Record<string, unknown>;
}

export interface EmailIntentResult {
  primaryIntent: string;
  secondaryIntents: string[];
  tone: "positive" | "neutral" | "negative" | "urgent";
  businessDomain:
    | "finance"
    | "contracts"
    | "sales"
    | "support"
    | "shipping"
    | "legal"
    | "other";
  confidence: number;
  reasons: string[];
}

export interface ExtractedEmailFacts {
  entities: Record<string, string[]>;
  amounts: Array<{
    currency: string;
    value: number;
    confidence: number;
    citations: EmailEvidenceRef[];
  }>;
  dates: Array<{
    label: string;
    isoDate: string;
    confidence: number;
    citations: EmailEvidenceRef[];
  }>;
  riskSignals: string[];
  questionsAsked: string[];
}

export interface ProposedActionRecord {
  type: ActionType;
  riskLevel: RiskLevel;
  requiresApproval: boolean;
  confidence: number;
  title: string;
  payload: Record<string, unknown>;
  citations: EmailEvidenceRef[];
}

export interface ProcessingDecision {
  matchedRuleIds: string[];
  rationaleSummary: string;
  actions: ProposedActionRecord[];
  escalationNeeded: boolean;
}

export interface ProcessingRunRecord {
  id: string;
  emailMessageId: string;
  workspaceId: string;
  mode: ProcessingMode;
  status: ProcessingStatus;
  emailIntent?: EmailIntentResult;
  extractedFacts?: ExtractedEmailFacts;
  decision?: ProcessingDecision;
  createdAt: string;
  orchestration?: import("@/types/orchestration").OrchestrationRunResult;
}

export interface AIModelRouteConfig {
  purpose: ModelPurpose;
  primaryModel: string;
  fallbackModel?: string;
  demoModel?: string;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  headers?: Record<string, string>;
}
