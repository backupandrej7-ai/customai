import { ExtractedDatasetMode, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { createAttachmentEvidence } from "@/lib/orchestration/email-ingestion-service";
import { parseFlexibleDate, toIsoDate } from "@/lib/utils/dates";
import { sha256 } from "@/lib/utils/hash";
import { asRecord } from "@/lib/utils/json";
import { normalizeWhitespace, uniqueStrings } from "@/lib/utils/text";
import { StructuredRule } from "@/lib/rules/schema";
import { NormalizedAttachmentRecord, NormalizedEmailRecord } from "@/types/orchestration";
import type { PersistedExtractedRowInput } from "@/lib/extractions/repository";

interface AttachmentSourceContext {
  attachment: NormalizedAttachmentRecord;
  text: string;
  lines: string[];
  rowLines: Array<{
    rowIndex: number;
    content: string;
    cells: string[];
  }>;
  metadata: Record<string, unknown>;
}

interface ExtractedFieldValue {
  value: string | number | boolean | null;
  confidence: number;
  evidence?: {
    snippet: string;
    rowIndex?: number;
  };
}

export interface DocumentExtractionPlan {
  ruleId: string;
  datasetKey: string;
  title: string;
  mode: ExtractedDatasetMode;
  columns: Array<{
    key: string;
    label: string;
    outputType: string;
  }>;
  rows: PersistedExtractedRowInput[];
  skippedReasons: string[];
  missingFieldKeys: string[];
  noExtractionReason?: string;
}

function normalize(value: string) {
  return normalizeWhitespace(value).toLowerCase();
}

function normalizeMultilineText(value: string) {
  return value
    .split(/\r?\n/)
    .map((line) => normalizeWhitespace(line))
    .filter(Boolean)
    .join("\n");
}

function splitLineCells(content: string) {
  if (content.includes(" | ")) {
    return content.split(" | ").map((item) => normalizeWhitespace(item));
  }

  if (content.includes(",")) {
    return content.split(",").map((item) => normalizeWhitespace(item));
  }

  if (content.includes("\t")) {
    return content.split("\t").map((item) => normalizeWhitespace(item));
  }

  return [normalizeWhitespace(content)];
}

function buildRowLines(text: string) {
  return text
    .split(/\r?\n/)
    .map((line) => normalizeWhitespace(line))
    .filter(Boolean)
    .map((content, index) => ({
      rowIndex: index + 1,
      content,
      cells: splitLineCells(content)
    }));
}

function parseAmount(raw: string) {
  const match = raw.match(/-?\d+(?:[.,]\d+)?/);
  if (!match) {
    return null;
  }

  return Number(match[0].replace(",", "."));
}

function findKeywordDate(text: string, keywords: string[]) {
  const lines = text.split(/\r?\n/);

  for (const line of lines) {
    const normalizedLine = normalize(line);
    if (!keywords.some((keyword) => normalizedLine.includes(keyword))) {
      continue;
    }

    const candidates = Array.from(
      line.matchAll(
        /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./]\d{4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}, \d{4})\b/gi
      )
    )
      .map((match) => match[1])
      .filter((value): value is string => Boolean(value));

    for (const candidate of candidates) {
      const parsed = parseFlexibleDate(candidate);
      if (parsed) {
        return {
          value: toIsoDate(parsed),
          evidence: normalizeWhitespace(line)
        };
      }
    }
  }

  return null;
}

function findLabeledValue(text: string, labels: string[]) {
  for (const label of labels) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const matcher = new RegExp(`${escaped}\\s*(?:[:#-]|is)?\\s*([^\\n|,;]+)`, "i");
    const match = text.match(matcher);
    const value = match?.[1]?.trim();

    if (value) {
      return {
        value,
        evidence: normalizeWhitespace(match?.[0] ?? value)
      };
    }
  }

  return null;
}

function findEmailValue(text: string) {
  const match = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  if (!match) {
    return null;
  }

  return {
    value: match[0],
    evidence: match[0]
  };
}

function findPhoneValue(text: string) {
  const match = text.match(/(?:\+?\d[\d\s().-]{7,}\d)/);
  if (!match) {
    return null;
  }

  return {
    value: normalizeWhitespace(match[0]),
    evidence: normalizeWhitespace(match[0])
  };
}

function findFullNameValue(text: string) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => normalizeWhitespace(line))
    .filter(Boolean);

  const candidate = lines.find(
    (line) =>
      /^[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,3}$/.test(line) &&
      !/@/.test(line) &&
      !/\b(invoice|contract|report|tracking|destination|project)\b/i.test(line)
  );

  if (!candidate) {
    return null;
  }

  return {
    value: candidate,
    evidence: candidate
  };
}

function buildFieldAliases(field: {
  key: string;
  label: string;
}) {
  const seed = uniqueStrings([
    field.label,
    field.key.replaceAll("_", " "),
    ...field.label.split(/\s+/),
    ...field.key.split("_")
  ].filter((value) => value.trim().length > 1));

  const synonymMap: Record<string, string[]> = {
    amount: ["total", "value", "balance", "price", "cost"],
    total: ["amount", "balance", "grand total"],
    number: ["no", "#", "id", "reference"],
    invoice: ["bill"],
    company: ["vendor", "supplier", "business", "counterparty"],
    deadline: ["due date", "due"],
    expiry: ["expiration", "expires"],
    expiration: ["expiry", "expires"],
    date: ["dated", "issued on"],
    name: ["full name"]
  };

  const aliases = new Set<string>();
  for (const item of seed) {
    const normalizedItem = normalizeWhitespace(item);
    if (!normalizedItem) {
      continue;
    }

    aliases.add(normalizedItem);
    for (const token of normalizedItem.toLowerCase().split(/\s+/)) {
      for (const synonym of synonymMap[token] ?? []) {
        aliases.add(normalizedItem.toLowerCase().replace(token, synonym));
        aliases.add(synonym);
      }
    }
  }

  return Array.from(aliases);
}

function findLabeledValueByAliases(text: string, aliases: string[]) {
  for (const alias of aliases) {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const matcher = new RegExp(`${escaped}\\s*(?:[:#-]|is)?\\s*([^\\n|,;]+)`, "i");
    const match = text.match(matcher);
    const value = match?.[1]?.trim();
    if (value) {
      return {
        value,
        evidence: normalizeWhitespace(match?.[0] ?? value)
      };
    }
  }

  return null;
}

function detectFieldValue(field: {
  key: string;
  label: string;
  outputType: string;
}, source: AttachmentSourceContext): ExtractedFieldValue {
  const lowerKey = `${field.key} ${field.label}`.toLowerCase();
  const text = source.text;
  const aliases = buildFieldAliases(field);

  const metadataValue = source.metadata[field.key] ?? source.metadata[field.label];
  if (
    metadataValue != null &&
    (typeof metadataValue === "string" || typeof metadataValue === "number" || typeof metadataValue === "boolean")
  ) {
    return {
      value: metadataValue,
      confidence: 0.88,
      evidence: { snippet: `${field.label}: ${String(metadataValue)}` }
    };
  }

  if (lowerKey.includes("email")) {
    const match = findEmailValue(text);
    return match
      ? { value: match.value, confidence: 0.92, evidence: { snippet: match.evidence } }
      : { value: null, confidence: 0 };
  }

  if (lowerKey.includes("phone")) {
    const match = findPhoneValue(text);
    return match
      ? { value: match.value, confidence: 0.9, evidence: { snippet: match.evidence } }
      : { value: null, confidence: 0 };
  }

  if (lowerKey.includes("invoice number")) {
    const match = findLabeledValue(text, ["invoice number", "invoice no", "invoice #"]);
    return match
      ? { value: match.value, confidence: 0.92, evidence: { snippet: match.evidence } }
      : { value: null, confidence: 0 };
  }

  if (lowerKey.includes("tracking")) {
    const match = findLabeledValue(text, ["tracking number", "tracking no", "tracking #"]);
    return match
      ? { value: match.value, confidence: 0.92, evidence: { snippet: match.evidence } }
      : { value: null, confidence: 0 };
  }

  if (lowerKey.includes("partner company")) {
    const match = findLabeledValue(text, ["partner company", "partner", "counterparty"]);
    return match
      ? { value: match.value, confidence: 0.9, evidence: { snippet: match.evidence } }
      : { value: null, confidence: 0 };
  }

  if (lowerKey.includes("company")) {
    const match = findLabeledValue(text, ["company name", "company", "vendor", "supplier"]);
    return match
      ? { value: match.value, confidence: 0.88, evidence: { snippet: match.evidence } }
      : { value: null, confidence: 0 };
  }

  if (lowerKey.includes("destination")) {
    const match = findLabeledValue(text, ["destination", "ship to", "delivery destination"]);
    return match
      ? { value: match.value, confidence: 0.88, evidence: { snippet: match.evidence } }
      : { value: null, confidence: 0 };
  }

  if (lowerKey.includes("project")) {
    const match = findLabeledValue(text, ["project name", "project"]);
    return match
      ? { value: match.value, confidence: 0.88, evidence: { snippet: match.evidence } }
      : { value: null, confidence: 0 };
  }

  if (lowerKey.includes("employee name") || lowerKey.includes("full name")) {
    const labeled = findLabeledValue(text, ["employee name", "full name", "name"]);
    if (labeled) {
      return {
        value: labeled.value,
        confidence: 0.86,
        evidence: { snippet: labeled.evidence }
      };
    }

    const inferred = findFullNameValue(text);
    return inferred
      ? { value: inferred.value, confidence: 0.72, evidence: { snippet: inferred.evidence } }
      : { value: null, confidence: 0 };
  }

  if (
    lowerKey.includes("date") ||
    lowerKey.includes("deadline") ||
    lowerKey.includes("expiry") ||
    lowerKey.includes("expiration")
  ) {
    const keywords = [
      lowerKey.includes("invoice") ? "invoice" : "",
      lowerKey.includes("delivery") ? "delivery" : "",
      lowerKey.includes("deadline") ? "deadline" : "",
      lowerKey.includes("expiry") || lowerKey.includes("expiration") ? "expir" : "",
      lowerKey.includes("contract") ? "contract" : "",
      "date"
    ].filter(Boolean);
    const match = findKeywordDate(text, keywords);
    return match
      ? { value: match.value, confidence: 0.9, evidence: { snippet: match.evidence } }
      : { value: null, confidence: 0 };
  }

  if (
    lowerKey.includes("amount") ||
    lowerKey.includes("total") ||
    lowerKey.includes("price") ||
    lowerKey.includes("cost") ||
    lowerKey.includes("balance")
  ) {
    const labeled = findLabeledValue(text, ["total amount", "invoice total", "total", "amount", "balance"]);
    const amount = parseAmount(labeled?.value ?? "");
    return amount != null
      ? {
          value: amount,
          confidence: 0.9,
          evidence: { snippet: labeled?.evidence ?? String(amount) }
        }
      : { value: null, confidence: 0 };
  }

  const generic = findLabeledValueByAliases(text, aliases);
  return generic
    ? { value: generic.value, confidence: 0.76, evidence: { snippet: generic.evidence } }
    : { value: null, confidence: 0 };
}

function coerceRowCellValue(
  raw: string,
  outputType: string
): string | number | boolean | null {
  const value = normalizeWhitespace(raw);
  if (!value) {
    return null;
  }

  if (outputType === "number") {
    return parseAmount(value);
  }

  if (outputType === "date") {
    const parsed = parseFlexibleDate(value);
    return parsed ? toIsoDate(parsed) : null;
  }

  if (outputType === "boolean") {
    if (/^(true|yes|y|active)$/i.test(value)) {
      return true;
    }
    if (/^(false|no|n|inactive)$/i.test(value)) {
      return false;
    }
    return null;
  }

  return value;
}

function detectHeaderIndex(headers: string[], field: { key: string; label: string }) {
  const normalizedHeaders = headers.map((header) => normalize(header));
  const candidates = [field.label, field.key.replaceAll("_", " ")].map((item) => normalize(item));

  return normalizedHeaders.findIndex((header) =>
    candidates.some((candidate) => header === candidate || header.includes(candidate) || candidate.includes(header))
  );
}

function buildAttachmentSource(
  attachment: NormalizedAttachmentRecord,
  documentRecord?: {
    parsedText: string | null;
    extractedFacts: Prisma.JsonValue | null;
    chunks: Array<{
      content: string;
      sheetName: string | null;
      rowStart: number | null;
    }>;
  }
): AttachmentSourceContext {
  const text = normalizeMultilineText(documentRecord?.parsedText ?? attachment.extractedText ?? "");
  const rowLines =
    documentRecord?.chunks.length && documentRecord.chunks.length > 0
      ? documentRecord.chunks.map((chunk, index) => ({
          rowIndex: chunk.rowStart ?? index + 1,
          content: normalizeWhitespace(chunk.content),
          cells: splitLineCells(normalizeWhitespace(chunk.content))
        }))
      : buildRowLines(text);

  return {
    attachment,
    text,
    lines: text.split(/\r?\n/).map((line) => normalizeWhitespace(line)).filter(Boolean),
    rowLines,
    metadata: asRecord(documentRecord?.extractedFacts)
  };
}

function attachmentMatchesDocumentTypes(
  attachment: NormalizedAttachmentRecord,
  documentTypes: string[]
) {
  if (documentTypes.length === 0) {
    return true;
  }

  const haystack = normalize(`${attachment.documentType} ${attachment.filename} ${attachment.mimeType}`);
  return documentTypes.some((documentType) => haystack.includes(normalize(documentType)));
}

function attachmentMatchesKeywords(
  attachment: NormalizedAttachmentRecord,
  keywords: string[]
) {
  if (keywords.length === 0) {
    return true;
  }

  const haystack = normalize(`${attachment.filename}\n${attachment.extractedText}`);
  return keywords.some((keyword) => haystack.includes(normalize(keyword)));
}

function buildRowEvidence(
  source: AttachmentSourceContext,
  snippet: string,
  rowIndex?: number
) {
  return {
    attachment: createAttachmentEvidence(source.attachment, snippet, rowIndex ? { row: rowIndex } : undefined)
  };
}

function buildSingleRecordRows(input: {
  source: AttachmentSourceContext;
  email: NormalizedEmailRecord;
  rule: StructuredRule;
}) {
  const rowValues: Record<string, unknown> = {};
  const evidence: Record<string, unknown> = {};
  let confidenceTotal = 0;
  let populatedCount = 0;

  for (const field of input.rule.documentExtraction.fields) {
    const extracted = detectFieldValue(field, input.source);
    rowValues[field.key] = extracted.value;
    if (extracted.evidence) {
      evidence[field.key] = buildRowEvidence(input.source, extracted.evidence.snippet, extracted.evidence.rowIndex);
    }
    if (extracted.value != null) {
      confidenceTotal += extracted.confidence;
      populatedCount += 1;
    }
  }

  if (populatedCount === 0) {
    return [];
  }

  return [
    {
      rowIndex: 0,
      emailAttachmentId: input.source.attachment.id,
      documentId: input.source.attachment.documentId,
      dedupeKey: sha256(
        JSON.stringify({
          workspaceId: input.email.workspaceId,
          ruleId: input.rule.name,
          emailMessageId: input.email.emailMessageId,
          attachmentId: input.source.attachment.id,
          rowIndex: 0
        })
      ),
      sourceFilename: input.source.attachment.filename,
      emailSubject: input.email.subject,
      senderAddress: input.email.fromAddress,
      fields: rowValues,
      evidence,
      confidence: Number((confidenceTotal / Math.max(populatedCount, 1)).toFixed(4))
    } satisfies PersistedExtractedRowInput
  ];
}

function buildMultiRowRows(input: {
  source: AttachmentSourceContext;
  email: NormalizedEmailRecord;
  rule: StructuredRule;
}) {
  const rows = input.source.rowLines;
  if (rows.length < 2) {
    return buildSingleRecordRows(input);
  }

  const headers = rows[0]?.cells ?? [];
  const fieldIndexes = input.rule.documentExtraction.fields.map((field) => ({
    field,
    index: detectHeaderIndex(headers, field)
  }));

  return rows
    .slice(1)
    .map((row) => {
      const values: Record<string, unknown> = {};
      let populatedCount = 0;
      let confidenceTotal = 0;

      for (const item of fieldIndexes) {
        const rawValue = item.index >= 0 ? row.cells[item.index] ?? "" : "";
        const coerced = coerceRowCellValue(rawValue, item.field.outputType);
        values[item.field.key] = coerced;

        if (coerced != null) {
          populatedCount += 1;
          confidenceTotal += 0.93;
        }
      }

      if (input.rule.documentExtraction.conditions.overdueOnly) {
        const dateField = input.rule.documentExtraction.fields.find((field) => field.outputType === "date");
        const rawDate = dateField ? values[dateField.key] : null;
        const parsed = typeof rawDate === "string" ? parseFlexibleDate(rawDate) : null;
        if (!parsed || parsed.getTime() >= Date.now()) {
          return null;
        }
      }

      if (populatedCount === 0) {
        return null;
      }

      return {
        rowIndex: row.rowIndex,
        emailAttachmentId: input.source.attachment.id,
        documentId: input.source.attachment.documentId,
        dedupeKey: sha256(
          JSON.stringify({
            workspaceId: input.email.workspaceId,
            ruleId: input.rule.name,
            emailMessageId: input.email.emailMessageId,
            attachmentId: input.source.attachment.id,
            rowIndex: row.rowIndex
          })
        ),
        sourceFilename: input.source.attachment.filename,
        emailSubject: input.email.subject,
        senderAddress: input.email.fromAddress,
        fields: values,
        evidence: buildRowEvidence(input.source, row.content, row.rowIndex),
        confidence: Number((confidenceTotal / Math.max(populatedCount, 1)).toFixed(4))
      } satisfies PersistedExtractedRowInput;
    })
    .filter((row) => row !== null) as PersistedExtractedRowInput[];
}

function determineDatasetMode(rule: StructuredRule) {
  switch (rule.documentExtraction.mode) {
    case "single_record":
      return ExtractedDatasetMode.SINGLE_RECORD;
    case "multi_row":
      return ExtractedDatasetMode.MULTI_ROW;
    default:
      return ExtractedDatasetMode.INFERRED;
  }
}

export async function buildDocumentExtractionPlans(input: {
  workspaceId: string;
  email: NormalizedEmailRecord;
  matchedRules: Array<{
    ruleId: string;
    ruleName: string;
    rule: StructuredRule;
  }>;
}) {
  const documentIds = input.email.attachments
    .map((attachment) => attachment.documentId)
    .filter((value): value is string => Boolean(value));
  const documents =
    documentIds.length > 0
      ? await prisma.document.findMany({
          where: {
            workspaceId: input.workspaceId,
            id: {
              in: documentIds
            }
          },
          include: {
            chunks: {
              orderBy: {
                chunkIndex: "asc"
              }
            }
          }
        })
      : [];
  const documentsById = new Map(documents.map((document) => [document.id, document]));

  return input.matchedRules
    .filter((item) => item.rule.requiresDocumentExtraction || item.rule.documentExtraction.enabled)
    .map((item) => {
      const skippedReasons: string[] = [];
      if (input.email.attachments.length === 0) {
        skippedReasons.push("No attachments were present on the matched email.");
      }

      const matchingAttachments = input.email.attachments.filter(
        (attachment) =>
          attachment.extractedText &&
          attachmentMatchesDocumentTypes(attachment, item.rule.documentExtraction.documentTypes) &&
          attachmentMatchesKeywords(
            attachment,
            item.rule.documentExtraction.conditions.attachmentKeywords
          )
      );

      if (matchingAttachments.length === 0) {
        skippedReasons.push("No attachment matched the document extraction rule.");
      }

      const rows = matchingAttachments.flatMap((attachment) => {
        const source = buildAttachmentSource(
          attachment,
          attachment.documentId ? documentsById.get(attachment.documentId) : undefined
        );
        const mode =
          item.rule.documentExtraction.mode === "inferred"
            ? attachment.documentType === "spreadsheet" || attachment.documentType === "pricing_sheet"
              ? "multi_row"
              : "single_record"
            : item.rule.documentExtraction.mode;

        return mode === "multi_row"
          ? buildMultiRowRows({
              source,
              email: input.email,
              rule: item.rule
            })
          : buildSingleRecordRows({
              source,
              email: input.email,
              rule: item.rule
            });
      });

      return {
        ruleId: item.ruleId,
        datasetKey:
          item.rule.documentExtraction.outputDatasetKey ?? `${item.ruleId}_document_extract`,
        title: `${item.ruleName} extracted data`,
        mode: determineDatasetMode(item.rule),
        columns: item.rule.documentExtraction.fields.map((field) => ({
          key: field.key,
          label: field.label,
          outputType: field.outputType
        })),
        rows,
        skippedReasons,
        missingFieldKeys: item.rule.documentExtraction.fields
          .filter((field) => !rows.some((row) => row.fields[field.key] != null))
          .map((field) => field.key),
        noExtractionReason:
          rows.length === 0
            ? skippedReasons[0] ?? "No requested fields were found in the matched files."
            : undefined
      } satisfies DocumentExtractionPlan;
    });
}
