import { parseFlexibleDate, toIsoDate } from "@/lib/utils/dates";
import { normalizeWhitespace, truncateText } from "@/lib/utils/text";
import {
  AttachmentUnderstandingRecord,
  ExtractedFactRecord,
  NormalizedAttachmentRecord
} from "@/types/orchestration";
import { createAttachmentEvidence } from "@/lib/orchestration/email-ingestion-service";

function heuristicAttachmentFacts(attachment: NormalizedAttachmentRecord): ExtractedFactRecord[] {
  const facts: ExtractedFactRecord[] = [];
  const text = attachment.extractedText;

  const amountMatches = Array.from(
    text.matchAll(/\b(?:EUR|USD)\s?(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s?(EUR|USD)\b/gi)
  );

  for (const match of amountMatches.slice(0, 4)) {
    const currency = (match[2] ? match[3] : match[0].match(/EUR|USD/i)?.[0]) ?? "EUR";
    const rawValue = match[1] ?? match[2];
    facts.push({
      key: "amount",
      label: "Amount",
      type: "number",
      value: Number(String(rawValue).replace(",", ".")),
      confidence: 0.9,
      deterministic: true,
      disputed: false,
      evidence: [createAttachmentEvidence(attachment, match[0])]
    });
    facts.push({
      key: "currency",
      label: "Currency",
      type: "string",
      value: String(currency).toUpperCase(),
      confidence: 0.94,
      deterministic: true,
      disputed: false,
      evidence: [createAttachmentEvidence(attachment, match[0])]
    });
  }

  const dateMatches = Array.from(
    text.matchAll(
      /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./]\d{4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}, \d{4})\b/gi
    )
  );

  for (const match of dateMatches.slice(0, 6)) {
    const dateValue = match[1];
    if (!dateValue) {
      continue;
    }

    const parsed = parseFlexibleDate(dateValue);
    if (!parsed) {
      continue;
    }

    const label = /expir|termination|renewal/i.test(text) ? "Contract expiry date" : "Document date";
    facts.push({
      key: /expir|termination|renewal/i.test(text) ? "contract_expiry_date" : "document_date",
      label,
      type: "date",
      value: toIsoDate(parsed),
      confidence: 0.88,
      deterministic: true,
      disputed: false,
      evidence: [createAttachmentEvidence(attachment, dateValue)]
    });
  }

  if (/invoice/i.test(text) || attachment.documentType === "invoice") {
    facts.push({
      key: "file_document_type",
      label: "Document type",
      type: "string",
      value: "invoice",
      confidence: 0.93,
      deterministic: true,
      disputed: false,
      evidence: [createAttachmentEvidence(attachment, "invoice")]
    });
  }

  if (/overdue|deadline|due date/i.test(text) || attachment.documentType === "spreadsheet") {
    facts.push({
      key: "file_document_type",
      label: "Document type",
      type: "string",
      value: "deadline_sheet",
      confidence: 0.85,
      deterministic: true,
      disputed: false,
      evidence: [createAttachmentEvidence(attachment, "deadline sheet")]
    });
  }

  return facts;
}

function heuristicAttachmentSummary(
  attachment: NormalizedAttachmentRecord
): AttachmentUnderstandingRecord {
  const facts = heuristicAttachmentFacts(attachment);
  return {
    attachmentId: attachment.id,
    summary: truncateText(
      normalizeWhitespace(
        attachment.extractedText ||
          `${attachment.filename} (${attachment.mimeType}) was attached without extracted text.`
      ),
      240
    ),
    documentType: attachment.documentType,
    keyFacts: facts,
    evidence: facts.flatMap((fact) => fact.evidence).slice(0, 4)
  };
}

export async function understandAttachments(
  _workspaceId: string,
  attachments: NormalizedAttachmentRecord[]
): Promise<AttachmentUnderstandingRecord[]> {
  return attachments.map(heuristicAttachmentSummary);
}
