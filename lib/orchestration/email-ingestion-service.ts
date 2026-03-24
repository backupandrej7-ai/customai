import { sha256 } from "@/lib/utils/hash";
import { normalizeWhitespace, truncateText } from "@/lib/utils/text";
import { EmailContentRecord } from "@/types/domain";
import {
  EvidenceRecord,
  NormalizedAttachmentRecord,
  NormalizedEmailRecord,
  ThreadMessageRecord
} from "@/types/orchestration";

function stripHtml(input?: string) {
  if (!input) {
    return "";
  }

  return normalizeWhitespace(input.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " "));
}

function normalizeAttachmentText(input?: string) {
  if (!input) {
    return "";
  }

  return input
    .split(/\r?\n/)
    .map((line) => normalizeWhitespace(line))
    .filter(Boolean)
    .join("\n");
}

function guessDocumentType(filename: string, mimeType: string) {
  const lowered = `${filename} ${mimeType}`.toLowerCase();

  if (lowered.includes("invoice")) {
    return "invoice";
  }
  if (lowered.includes("contract") || lowered.includes("agreement")) {
    return "contract";
  }
  if (lowered.includes("price") || lowered.includes("quote")) {
    return "pricing_sheet";
  }
  if (lowered.includes("csv") || lowered.includes("xlsx") || lowered.includes("spreadsheet")) {
    return "spreadsheet";
  }
  if (lowered.includes("policy") || lowered.includes("compliance")) {
    return "policy";
  }

  return "generic_document";
}

function normalizeAttachment(attachment: EmailContentRecord["attachments"][number]): NormalizedAttachmentRecord {
  return {
    id: attachment.id,
    filename: attachment.filename,
    mimeType: attachment.mimeType,
    sizeBytes: attachment.sizeBytes,
    documentId: attachment.documentId,
    extractedText: truncateText(normalizeAttachmentText(attachment.extractedText), 12000),
    documentType: guessDocumentType(attachment.filename, attachment.mimeType),
    metadata: {}
  };
}

function normalizeThreadContext(email: EmailContentRecord): ThreadMessageRecord[] {
  const threadItems = Array.isArray(email.metadata.threadContext)
    ? (email.metadata.threadContext as Array<Record<string, unknown>>)
    : [];

  return threadItems.slice(-6).map((item, index) => ({
    id: String(item.id ?? `thread-${index + 1}`),
    fromAddress: String(item.fromAddress ?? item.from ?? "unknown@example.com"),
    subject: item.subject ? String(item.subject) : undefined,
    snippet: item.snippet ? String(item.snippet) : undefined,
    receivedAt: String(item.receivedAt ?? new Date().toISOString())
  }));
}

export function buildProcessingKey(input: {
  workspaceId: string;
  emailProfileId: string;
  emailMessageId: string;
  email: EmailContentRecord;
}) {
  return sha256(
    JSON.stringify({
      workspaceId: input.workspaceId,
      emailProfileId: input.emailProfileId,
      emailMessageId: input.emailMessageId,
      subject: input.email.envelope.subject ?? "",
      fromAddress: input.email.envelope.from.email,
      bodyText: input.email.bodyText ?? "",
      attachmentFingerprints: input.email.attachments.map((attachment) => ({
        filename: attachment.filename,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
        documentId: attachment.documentId ?? null
      }))
    })
  );
}

export function normalizeEmailForProcessing(input: {
  workspaceId: string;
  emailProfileId: string;
  emailMessageId: string;
  email: EmailContentRecord;
  workspaceContext?: Record<string, unknown>;
  profileContext?: Record<string, unknown>;
}): NormalizedEmailRecord {
  const htmlDerivedText = stripHtml(input.email.bodyHtml);
  const bodyText = truncateText(
    normalizeWhitespace(input.email.bodyText ?? htmlDerivedText ?? ""),
    20000
  );

  return {
    processingKey: buildProcessingKey(input),
    workspaceId: input.workspaceId,
    emailProfileId: input.emailProfileId,
    emailMessageId: input.emailMessageId,
    threadExternalId: input.email.envelope.threadExternalId,
    subject: normalizeWhitespace(input.email.envelope.subject ?? "(no subject)"),
    fromAddress: input.email.envelope.from.email,
    toAddresses: input.email.envelope.to.map((item) => item.email),
    ccAddresses: input.email.envelope.cc?.map((item) => item.email) ?? [],
    labels: input.email.envelope.labels,
    bodyText,
    bodyHtml: input.email.bodyHtml,
    htmlDerivedText,
    receivedAt: input.email.envelope.receivedAt,
    workspaceContext: input.workspaceContext ?? {},
    profileContext: input.profileContext ?? {},
    metadata: input.email.metadata,
    attachments: input.email.attachments.map(normalizeAttachment),
    threadContext: normalizeThreadContext(input.email),
    snapshot: {
      envelope: input.email.envelope,
      bodyText,
      htmlDerivedText,
      metadata: input.email.metadata,
      attachmentCount: input.email.attachments.length
    }
  };
}

export function createBodyEvidence(email: NormalizedEmailRecord, snippet?: string): EvidenceRecord {
  return {
    sourceType: "email_body",
    sourceId: email.emailMessageId,
    sourceName: email.subject,
    snippet: truncateText(snippet ?? email.bodyText, 280),
    confidence: 0.95
  };
}

export function createAttachmentEvidence(
  attachment: NormalizedAttachmentRecord,
  snippet?: string,
  location?: EvidenceRecord["location"]
): EvidenceRecord {
  return {
    sourceType: "email_attachment",
    sourceId: attachment.id,
    sourceName: attachment.filename,
    snippet: truncateText(snippet ?? attachment.extractedText, 280),
    confidence: 0.9,
    location
  };
}
