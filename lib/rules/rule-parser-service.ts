import { z } from "zod";
import { resolveModelRoute } from "@/lib/ai/model-routing-service";
import { OpenRouterProvider } from "@/lib/ai/openrouter-provider";
import { StructuredRule, structuredRuleSchema } from "@/lib/rules/schema";
import { ruleParserPrompt } from "@/prompts/rule-parser";
import { normalizeWhitespace, uniqueStrings } from "@/lib/utils/text";

const parseRuleResultSchema = z.object({
  structuredRule: structuredRuleSchema,
  warnings: z.array(z.string()).default([]),
  ambiguityWarnings: z.array(z.string()).default([]),
  validationStatus: z.enum(["VALID", "WARNING", "INVALID"]).default("VALID"),
  parsedConfidence: z.number().min(0).max(1).default(0.8)
});

function clampConfidence(value: number) {
  return Math.max(0, Math.min(1, value));
}

function slugifyFieldKey(input: string) {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48) || "field";
}

function normalizeRequestedFieldLabel(input: string) {
  return input
    .replace(/\bif present\b/gi, "")
    .replace(/\bif available\b/gi, "")
    .replace(/\bonly\b/gi, "")
    .replace(/\brequested\b/gi, "")
    .replace(/\bthe\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^and\s+/i, "")
    .replace(/[.;,:]+$/g, "")
    .trim();
}

function splitRequestedFields(input: string) {
  return input
    .split(/,| and /i)
    .map((item) => normalizeRequestedFieldLabel(item))
    .filter((item) => item.length > 1);
}

function guessFieldType(label: string) {
  const lower = label.toLowerCase();
  if (
    lower.includes("amount") ||
    lower.includes("total") ||
    lower.includes("price") ||
    lower.includes("cost") ||
    lower.includes("balance")
  ) {
    return "number" as const;
  }

  if (
    lower.includes("date") ||
    lower.includes("deadline") ||
    lower.includes("expiry") ||
    lower.includes("expiration")
  ) {
    return "date" as const;
  }

  if (lower.startsWith("is ") || lower.startsWith("has ") || lower.includes("flag")) {
    return "boolean" as const;
  }

  return "string" as const;
}

function detectEmailAddresses(input: string) {
  return Array.from(new Set(input.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? []));
}

function detectDomains(input: string) {
  const domains = Array.from(
    new Set(
      Array.from(
        input.matchAll(/\b(?:from|sender|domain)\s+([a-z0-9.-]+\.[a-z]{2,})\b/gi)
      ).map((match) => (match[1] ?? "").toLowerCase())
    )
  );

  return domains.filter((domain) => !domain.includes("@"));
}

function detectAttachmentTypes(input: string) {
  const lower = input.toLowerCase();
  return uniqueStrings([
    lower.includes("pdf") ? "pdf" : undefined,
    lower.includes("docx") || lower.includes("word") ? "docx" : undefined,
    lower.includes("xlsx") || lower.includes("excel") || lower.includes("spreadsheet")
      ? "spreadsheet"
      : undefined,
    lower.includes("csv") ? "csv" : undefined,
    lower.includes("invoice") ? "invoice" : undefined,
    lower.includes("contract") || lower.includes("agreement") ? "contract" : undefined,
    lower.includes("txt") || lower.includes("text file") ? "txt" : undefined
  ].filter((value): value is string => Boolean(value)));
}

function detectRequestedFieldLabels(input: string) {
  const patterns = [
    /\bextract\s+(.+?)\s+from\b/i,
    /\bcapture\s+(.+?)\s+from\b/i,
    /\bcollect\s+(.+?)\s+from\b/i,
    /\breturn\s+(.+?)\s+from\b/i,
    /\bextract\s+(.+?)(?:$|, then|\.|;)/i
  ];

  for (const pattern of patterns) {
    const match = input.match(pattern);
    const candidate = match?.[1]?.trim();
    if (!candidate) {
      continue;
    }

    const labels = splitRequestedFields(candidate).filter(
      (item) => !/attachment|document|documents|email|emails|file|files|rule|conditions/i.test(item)
    );
    if (labels.length > 0) {
      return labels;
    }
  }

  return [];
}

function detectDocumentExtraction(input: string) {
  const lower = input.toLowerCase();
  const requestedFields = detectRequestedFieldLabels(input);
  const attachmentTypes = detectAttachmentTypes(input);
  const extractionVerb = /\bextract\b|\bcapture\b|\bcollect\b|\brecord\b|\breturn\b/i.test(input);
  const documentCue =
    /\battachment\b|\battachments\b|\bdocument\b|\bdocuments\b|\bfile\b|\bfiles\b|\bpdf\b|\bdocx\b|\bxlsx\b|\bcsv\b|\bspreadsheet\b/i.test(
      lower
    ) || attachmentTypes.length > 0;

  if (!extractionVerb || !documentCue || requestedFields.length === 0) {
    return null;
  }

  const multiRow =
    lower.includes("rows") ||
    lower.includes("row-level") ||
    lower.includes("row level") ||
    lower.includes("each row") ||
    lower.includes("spreadsheet") ||
    lower.includes("xlsx") ||
    lower.includes("csv");

  return {
    enabled: true,
    mode: multiRow ? ("multi_row" as const) : ("single_record" as const),
    documentTypes: attachmentTypes,
    outputDatasetKey: `${slugifyFieldKey(attachmentTypes[0] ?? "documents")}_extract`,
    conditions: {
      attachmentKeywords: attachmentTypes.filter((type) => !["pdf", "docx", "csv", "txt"].includes(type)),
      requiresAttachments: true,
      overdueOnly: lower.includes("overdue")
    },
    fields: requestedFields.map((label, index) => ({
      id: `document-field-${index + 1}`,
      key: slugifyFieldKey(label),
      label,
      instructions: `Extract ${label} from the matched source and return null if missing.`,
      outputType: guessFieldType(label),
      required: false
    }))
  };
}

function detectLabel(input: string) {
  const match =
    input.match(/label(?: the email| it)?\s+(.+?)(?=\s+(?:and|then)\s+(?:create|draft|reply|respond|forward|archive|mark|label|tag|notify|escalate|summari[sz]e)\b|[.,;]|$)/i) ??
    input.match(/tag(?: the email| it)?\s+(.+?)(?=\s+(?:and|then)\s+(?:create|draft|reply|respond|forward|archive|mark|label|tag|notify|escalate|summari[sz]e)\b|[.,;]|$)/i) ??
    input.match(/mark(?: the email| it)?\s+(.+?)(?=\s+(?:label|tag)\b|\s+(?:and|then)\s+(?:create|draft|reply|respond|forward|archive|notify|escalate|summari[sz]e)\b|[.,;]|$)/i);

  return match?.[1]?.trim();
}

function uniqueKeywordConditions(values: string[]) {
  return uniqueStrings(
    values
      .map((value) => normalizeWhitespace(value))
      .map((value) => value.replace(/^[("'`\[]+|[)"'`\]]+$/g, "").trim())
      .map((value) => value.replace(/\b(arrives?|comes?|received|is received|shows up)\b/gi, "").trim())
      .filter((value) => value.length >= 3)
      .filter((value) => !/^(email|emails|message|messages|it|them|this|that)$/i.test(value))
  );
}

function detectKeywordPhrases(input: string) {
  const matches = [
    ...input.matchAll(
      /\b(?:mentions?|contains?|includes?)\s+(.+?)(?=\s+(?:apply|add|put|label|tag|mark|create|draft|reply|respond|forward|archive|notify|escalate|summari[sz]e|extract|capture|collect)\b|[.;]|$)/gi
    ),
    ...input.matchAll(
      /\b(?:email|message|subject|body)\s+with\s+(.+?)(?=\s+(?:arrives?|comes?|is received|apply|add|put|label|tag|mark|create|draft|reply|respond|forward|archive|notify|escalate|summari[sz]e|extract|capture|collect)\b|[.;]|$)/gi
    ),
    ...input.matchAll(/\(([^)]+)\)/g)
  ];

  return uniqueKeywordConditions(
    matches.flatMap((match) =>
      (match[1] ?? "")
        .split(/,| and | or /i)
        .map((item) => item.trim())
        .filter(Boolean)
    )
  );
}

function detectPriorityRisk(actionTypes: string[]) {
  if (actionTypes.some((action) => ["FORWARD", "ESCALATE", "REPLY", "REPLY_ALL"].includes(action))) {
    return "HIGH" as const;
  }

  if (actionTypes.some((action) => ["CREATE_DRAFT", "ANSWER_WITH_KNOWLEDGE", "CREATE_TASK"].includes(action))) {
    return "MEDIUM" as const;
  }

  return "LOW" as const;
}

function detectConditions(naturalLanguage: string): StructuredRule["conditions"] {
  const conditions: StructuredRule["conditions"] = [];
  const lower = naturalLanguage.toLowerCase();
  const senderEmails = detectEmailAddresses(naturalLanguage);
  const domains = detectDomains(naturalLanguage);

  if (senderEmails.length > 0 && /\bfrom\b/i.test(lower)) {
    for (const email of senderEmails) {
      conditions.push({
        id: `sender-${slugifyFieldKey(email)}`,
        field: "email.sender",
        operator: "equals",
        value: email,
        caseSensitive: false,
        confidenceThreshold: 0.75
      });
    }
  }

  for (const domain of domains) {
    conditions.push({
      id: `sender-domain-${slugifyFieldKey(domain)}`,
      field: "email.from_domain",
      operator: "equals",
      value: domain,
      caseSensitive: false,
      confidenceThreshold: 0.72
    });
  }

  const bodyKeywords = detectKeywordPhrases(naturalLanguage);
  if (bodyKeywords.length > 0) {
    conditions.push({
      id: `body-keyword-${slugifyFieldKey(bodyKeywords.join("_"))}`,
      field: "email.body",
      operator: bodyKeywords.length === 1 ? "contains" : "in_list",
      value: bodyKeywords.length === 1 ? bodyKeywords[0] : bodyKeywords,
      caseSensitive: false,
      confidenceThreshold: 0.65
    });
  }

  if (/\bno attachment\b|\bwithout attachment\b|\bcontains no attachment\b/i.test(lower)) {
    conditions.push({
      id: "has-no-attachments",
      field: "email.has_attachments",
      operator: "equals",
      value: false,
      caseSensitive: false,
      confidenceThreshold: 0.8
    });
  } else if (/\bwith attachment\b|\bhas attachment\b|\battachment contains\b|\battachment includes\b/i.test(lower)) {
    conditions.push({
      id: "has-attachments",
      field: "email.has_attachments",
      operator: "equals",
      value: true,
      caseSensitive: false,
      confidenceThreshold: 0.75
    });
  }

  for (const attachmentType of detectAttachmentTypes(naturalLanguage)) {
    if (attachmentType === "spreadsheet") {
      conditions.push({
        id: "spreadsheet-attachment",
        field: "attachment.document_type",
        operator: "equals",
        value: "spreadsheet",
        caseSensitive: false,
        confidenceThreshold: 0.72
      });
      continue;
    }

    if (attachmentType === "pdf") {
      conditions.push({
        id: "pdf-attachment",
        field: "attachment.extension",
        operator: "equals",
        value: "pdf",
        caseSensitive: false,
        confidenceThreshold: 0.72
      });
      continue;
    }

    if (attachmentType === "csv") {
      conditions.push({
        id: "csv-attachment",
        field: "attachment.extension",
        operator: "equals",
        value: "csv",
        caseSensitive: false,
        confidenceThreshold: 0.72
      });
      continue;
    }

    if (attachmentType === "docx") {
      conditions.push({
        id: "docx-attachment",
        field: "attachment.extension",
        operator: "equals",
        value: "docx",
        caseSensitive: false,
        confidenceThreshold: 0.72
      });
      continue;
    }

    conditions.push({
      id: `${attachmentType}-document`,
      field: "attachment.document_type",
      operator: "contains",
      value: attachmentType,
      caseSensitive: false,
      confidenceThreshold: 0.68
    });
  }

  const withinDays = naturalLanguage.match(/within(?: the next)?\s+(\d+)\s+days/i);
  if (withinDays?.[1]) {
    conditions.push({
      id: "date-threshold",
      field: "fact.date",
      operator: "within_days",
      value: Number(withinDays[1]),
      caseSensitive: false,
      confidenceThreshold: 0.68
    });
  }

  if (/\bthread\b|\bfollow-up\b|\bfollow up\b/i.test(lower)) {
    conditions.push({
      id: "thread-follow-up",
      field: "thread.follow_up_detected",
      operator: "equals",
      value: true,
      caseSensitive: false,
      confidenceThreshold: 0.66
    });
  }

  return conditions.filter(
    (condition, index, values) =>
      values.findIndex(
        (item) =>
          item.field === condition.field &&
          item.operator === condition.operator &&
          String(item.value) === String(condition.value)
      ) === index
  );
}

function detectNoActionConditions(naturalLanguage: string): StructuredRule["noActionConditions"] {
  const noActionConditions: StructuredRule["noActionConditions"] = [];
  const lower = naturalLanguage.toLowerCase();

  if (/\bdo nothing unless\b/i.test(lower)) {
    noActionConditions.push({
      id: "default-no-action",
      description: "Do nothing unless the explicit rule conditions are satisfied.",
      reasonCode: "NEGATIVE_INSTRUCTION",
      conditions: []
    });
  }

  if (
    (/\bdo not act if\b|\bdo not extract\b|\bskip when\b|\bskip if\b/i.test(lower)) &&
    /\bno attachment\b|\bwithout attachment\b|\bcontains no attachment\b/i.test(lower)
  ) {
    noActionConditions.push({
      id: "skip-without-attachment",
      description: "Skip the rule when the required attachment is missing.",
      reasonCode: "INSUFFICIENT_EVIDENCE",
      conditions: [
        {
          id: "missing-attachment",
          field: "email.has_attachments",
          operator: "equals",
          value: false,
          caseSensitive: false,
          confidenceThreshold: 0.8
        }
      ]
    });
  }

  if (/\balready handled\b|\balready processed\b/i.test(lower)) {
    noActionConditions.push({
      id: "already-handled",
      description: "Skip when the thread was already handled.",
      reasonCode: "THREAD_ALREADY_HANDLED",
      conditions: [
        {
          id: "thread-already-handled",
          field: "thread.already_handled",
          operator: "equals",
          value: true,
          caseSensitive: false,
          confidenceThreshold: 0.75
        }
      ]
    });
  }

  return noActionConditions;
}

function detectActions(naturalLanguage: string): StructuredRule["actions"] {
  const actions: StructuredRule["actions"] = [];
  const lower = naturalLanguage.toLowerCase();
  const recipients = detectEmailAddresses(naturalLanguage);
  const label = detectLabel(naturalLanguage);

  if (label && /\b(label|tag|mark)\b/i.test(lower)) {
    actions.push({
      id: "apply-label",
      type: "APPLY_LABEL",
      config: { label },
      humanApprovalRequired: false
    });
  }

  const removeLabel = naturalLanguage.match(/remove label\s+([^.,]+)/i)?.[1]?.trim();
  if (removeLabel) {
    actions.push({
      id: "remove-label",
      type: "REMOVE_LABEL",
      config: { label: removeLabel },
      humanApprovalRequired: false
    });
  }

  if (/\bmark read\b/i.test(lower)) {
    actions.push({
      id: "mark-read",
      type: "MARK_READ",
      config: {},
      humanApprovalRequired: false
    });
  }

  if (/\bmark unread\b/i.test(lower)) {
    actions.push({
      id: "mark-unread",
      type: "MARK_UNREAD",
      config: {},
      humanApprovalRequired: false
    });
  }

  if (/\barchive\b/i.test(lower)) {
    actions.push({
      id: "archive",
      type: "ARCHIVE",
      config: {},
      humanApprovalRequired: false
    });
  }

  if (/\bdraft\b|\bprepare drafts?\b|\bprepare reply\b/i.test(lower)) {
    actions.push({
      id: "create-draft",
      type: "CREATE_DRAFT",
      config: {
        includeThreadContext: /\bthread\b/i.test(lower)
      },
      humanApprovalRequired: true
    });
  }

  if (/\breply all\b/i.test(lower)) {
    actions.push({
      id: "reply-all",
      type: "REPLY_ALL",
      config: {
        includeOriginalRecipients: true
      },
      humanApprovalRequired: true
    });
  } else if (/\breply\b|\brespond\b/i.test(lower) && !/\bdraft\b/i.test(lower)) {
    actions.push({
      id: "reply",
      type: "REPLY",
      config: {
        includeThreadContext: true
      },
      humanApprovalRequired: true
    });
  }

  if (/\bforward\b/i.test(lower)) {
    actions.push({
      id: "forward",
      type: "FORWARD",
      config: {
        to: recipients
      },
      humanApprovalRequired: true
    });
  }

  if (/\bescalate\b/i.test(lower)) {
    actions.push({
      id: "escalate",
      type: "ESCALATE",
      config: {},
      humanApprovalRequired: true
    });
  }

  if (/\bnotify\b|\balert\b/i.test(lower)) {
    actions.push({
      id: "notify",
      type: "NOTIFY",
      config: {},
      humanApprovalRequired: false
    });
  }

  if (/\bsummarize\b/i.test(lower)) {
    actions.push({
      id: "summarize",
      type: "SUMMARIZE",
      config: {},
      humanApprovalRequired: false
    });
  }

  if (/\btask\b|\bfollow up\b/i.test(lower)) {
    actions.push({
      id: "create-task",
      type: "CREATE_TASK",
      config: {},
      humanApprovalRequired: true
    });
  }

  if (/\bapproval\b|\bapprove\b|\breview\b|\bconfirm\b/i.test(lower)) {
    actions.push({
      id: "request-approval",
      type: "REQUEST_APPROVAL",
      config: {},
      humanApprovalRequired: true
    });
  }

  if (/\banswer\b.*\bdocuments?\b|\busing only that information\b|\buploaded documents\b/i.test(lower)) {
    actions.push({
      id: "answer-with-knowledge",
      type: "ANSWER_WITH_KNOWLEDGE",
      config: {
        citationRequired: true
      },
      humanApprovalRequired: true
    });
  }

  return actions.filter(
    (action, index, values) => values.findIndex((item) => item.type === action.type) === index
  );
}

function buildRequiredEvidence(
  naturalLanguage: string,
  conditions: StructuredRule["conditions"],
  extractionTargets: StructuredRule["extractionTargets"],
  documentExtraction: NonNullable<StructuredRule["documentExtraction"]>,
  actions: StructuredRule["actions"]
) {
  const lower = naturalLanguage.toLowerCase();
  const requirements: StructuredRule["requiredEvidence"] = [];

  if (conditions.some((condition) => condition.field.startsWith("attachment.")) || documentExtraction.enabled) {
    requirements.push({
      id: "attachment-evidence",
      description: "A matching attachment or document must be present.",
      source: "attachment",
      requiredFor: documentExtraction.enabled || extractionTargets.length > 0 ? "EXTRACTION" : "MATCH",
      mustBePresent: true,
      fieldKeys: extractionTargets.map((target) => target.key),
      minCount: 1,
      missingBehavior: extractionTargets.length > 0 ? "NO_EXTRACTION" : "NO_ACTION"
    });
  }

  if (/\bif present\b|\bif available\b|\bonly if\b|\bcontains\b/i.test(lower) && extractionTargets.length > 0) {
    requirements.push({
      id: "requested-fields-present",
      description: "Requested fields must be supported by evidence before extraction or action.",
      source: documentExtraction.enabled ? "document" : "fact",
      requiredFor: actions.length > 0 ? "ACTION" : "EXTRACTION",
      mustBePresent: true,
      fieldKeys: extractionTargets.map((target) => target.key),
      minCount: 1,
      missingBehavior: /\bnull\b|\bblank\b|\bempty\b|\bnot found\b/i.test(lower) ? "RETURN_NULL" : "NO_EXTRACTION"
    });
  }

  if (actions.some((action) => action.type === "ANSWER_WITH_KNOWLEDGE")) {
    requirements.push({
      id: "knowledge-grounding",
      description: "Ground the answer in retrieved company knowledge before drafting a response.",
      source: "knowledge_base",
      requiredFor: "ACTION",
      mustBePresent: true,
      fieldKeys: [],
      minCount: 1,
      missingBehavior: "NO_ACTION"
    });
  }

  if (conditions.some((condition) => condition.field.startsWith("thread."))) {
    requirements.push({
      id: "thread-context",
      description: "Thread context must be available for this rule.",
      source: "thread",
      requiredFor: "MATCH",
      mustBePresent: true,
      fieldKeys: [],
      minCount: 1,
      missingBehavior: "NO_ACTION"
    });
  }

  return requirements;
}

function detectIntentCategory(input: {
  actions: StructuredRule["actions"];
  extractionTargets: StructuredRule["extractionTargets"];
  documentExtractionEnabled: boolean;
  noActionConditions: StructuredRule["noActionConditions"];
}) {
  const hasExtraction = input.extractionTargets.length > 0 || input.documentExtractionEnabled;
  const actionTypes = input.actions.map((action) => action.type);

  if (input.noActionConditions.length > 0 && actionTypes.length === 0 && !hasExtraction) {
    return "NO_ACTION" as const;
  }

  if (hasExtraction && actionTypes.length > 0) {
    return "MIXED" as const;
  }

  if (hasExtraction) {
    return "EXTRACTION" as const;
  }

  if (actionTypes.some((action) => action === "APPLY_LABEL" || action === "REMOVE_LABEL")) {
    return "LABELING" as const;
  }

  if (actionTypes.some((action) => action === "CREATE_DRAFT" || action === "REPLY" || action === "REPLY_ALL")) {
    return "REPLY" as const;
  }

  if (actionTypes.some((action) => action === "ANSWER_WITH_KNOWLEDGE")) {
    return "KNOWLEDGE" as const;
  }

  if (actionTypes.some((action) => action === "REQUEST_APPROVAL" || action === "ESCALATE")) {
    return "APPROVAL" as const;
  }

  return "OTHER" as const;
}

function buildPolicyPreview(structuredRule: StructuredRule) {
  return {
    summary:
      structuredRule.parsedIntent.summary ||
      `${structuredRule.name}: ${structuredRule.parsedIntent.category.toLowerCase()} policy.`,
    when: uniqueStrings([
      ...structuredRule.conditions.map(
        (condition) => `${condition.field} ${condition.operator} ${String(condition.value ?? "")}`.trim()
      ),
      ...structuredRule.requiredEvidence
        .filter((requirement) => requirement.requiredFor === "MATCH")
        .map((requirement) => requirement.description)
    ]),
    extract: uniqueStrings([
      ...structuredRule.extractionTargets.map((target) => `${target.label}${target.required ? " (required)" : ""}`),
      ...structuredRule.documentExtraction.fields.map((field) => field.label)
    ]),
    actions: uniqueStrings([
      ...structuredRule.actions.map((action) => action.type),
      ...structuredRule.actionsRequired
    ]),
    avoid: uniqueStrings([
      ...structuredRule.actionsForbidden.map((action) => `Do not ${action.toLowerCase()}.`),
      ...structuredRule.noActionConditions.map((condition) => condition.description)
    ])
  };
}

function enrichStructuredRule(structuredRule: StructuredRule, naturalLanguage: string): StructuredRule {
  const lower = naturalLanguage.toLowerCase();
  const fallbackSourceHints = (
    structuredRule.sourcesToInspect.length > 0 ? structuredRule.sourcesToInspect : ["email.body"]
  ) as StructuredRule["sourcesToInspect"];
  const documentExtraction = structuredRule.documentExtraction?.enabled
    ? structuredRule.documentExtraction
    : detectDocumentExtraction(naturalLanguage) ?? structuredRule.documentExtraction;
  const extractionTargets =
    structuredRule.extractionTargets.length > 0
      ? structuredRule.extractionTargets
      : [
          ...structuredRule.extractionTasks.map((task) => ({
            id: task.id,
            key: task.target,
            label: task.target.replaceAll("_", " "),
            outputType: task.outputType as StructuredRule["extractionTargets"][number]["outputType"],
            required: task.required,
            nullWhenMissing: true,
            evidenceRequired: true,
            sourceHints: fallbackSourceHints
          })),
          ...(documentExtraction?.fields ?? []).map((field) => ({
            id: field.id,
            key: field.key,
            label: field.label,
            outputType: field.outputType as StructuredRule["extractionTargets"][number]["outputType"],
            required: field.required,
            nullWhenMissing: true,
            evidenceRequired: true,
            sourceHints: fallbackSourceHints
          }))
        ].filter(
          (target, index, values) => values.findIndex((item) => item.key === target.key) === index
        );
  const conditions = structuredRule.conditions.length > 0 ? structuredRule.conditions : detectConditions(naturalLanguage);
  const noActionConditions =
    structuredRule.noActionConditions.length > 0
      ? structuredRule.noActionConditions
      : detectNoActionConditions(naturalLanguage);
  const actions = structuredRule.actions.length > 0 ? structuredRule.actions : detectActions(naturalLanguage);
  const requiredEvidence =
    structuredRule.requiredEvidence.length > 0
      ? structuredRule.requiredEvidence
      : buildRequiredEvidence(
          naturalLanguage,
          conditions,
          extractionTargets,
          documentExtraction,
          actions
        );
  const actionsAllowed =
    structuredRule.actionsAllowed.length > 0
      ? structuredRule.actionsAllowed
      : uniqueStrings(actions.map((action) => action.type));
  const actionsForbidden = uniqueStrings([
    ...structuredRule.actionsForbidden,
    ...(/\bdo not extract\b|\bno extraction\b/i.test(lower) ? ["EXTRACT_FACTS"] : []),
    ...(/\bdo not reply\b|\bdo not draft\b/i.test(lower) ? ["REPLY", "CREATE_DRAFT"] : []),
    ...(/\bdo not act\b|\bdo nothing\b/i.test(lower) ? actionsAllowed : [])
  ]);
  const actionsRequired =
    structuredRule.actionsRequired.length > 0
      ? structuredRule.actionsRequired
      : uniqueStrings(
          actions
            .filter((action) => /\bmust\b|\brequired\b|\balways\b|\bshould\b/i.test(lower))
            .map((action) => action.type)
        );
  const parsedIntentCategory = detectIntentCategory({
    actions,
    extractionTargets,
    documentExtractionEnabled: documentExtraction.enabled,
    noActionConditions
  });
  const appliesTo = {
    scope:
      structuredRule.appliesTo.scope.length > 0
        ? structuredRule.appliesTo.scope
        : uniqueStrings([
            "email",
            documentExtraction.enabled ? "document" : undefined,
            documentExtraction.mode === "multi_row" ? "spreadsheet_row" : undefined,
            /\bthread\b|\bfollow-up\b|\bfollow up\b/i.test(lower) ? "thread" : undefined,
            actions.some((action) => action.type === "ANSWER_WITH_KNOWLEDGE") ? "knowledge_base" : undefined
          ].filter((value): value is NonNullable<StructuredRule["appliesTo"]["scope"]>[number] => Boolean(value))),
    profileScoped:
      structuredRule.appliesTo.profileScoped || structuredRule.trigger.emailProfileIds.length > 0,
    threadAware:
      structuredRule.appliesTo.threadAware ||
      conditions.some((condition) => condition.field.startsWith("thread.")) ||
      structuredRule.sourcesToInspect.includes("thread.history"),
    attachmentRequired:
      structuredRule.appliesTo.attachmentRequired ||
      documentExtraction.enabled ||
      conditions.some((condition) => condition.field.startsWith("attachment.")),
    documentRequired:
      structuredRule.appliesTo.documentRequired || documentExtraction.enabled,
    attachmentTypes:
      structuredRule.appliesTo.attachmentTypes.length > 0
        ? structuredRule.appliesTo.attachmentTypes
        : uniqueStrings(documentExtraction.documentTypes),
    senderEmails:
      structuredRule.appliesTo.senderEmails.length > 0
        ? structuredRule.appliesTo.senderEmails
        : detectEmailAddresses(naturalLanguage).filter((value) => /\bfrom\b/i.test(lower)),
    senderDomains:
      structuredRule.appliesTo.senderDomains.length > 0
        ? structuredRule.appliesTo.senderDomains
        : detectDomains(naturalLanguage)
  };
  const decisionPolicy = {
    defaultOutcome:
      structuredRule.decisionPolicy.defaultOutcome !== "NO_ACTION"
        ? structuredRule.decisionPolicy.defaultOutcome
        : actions.length > 0
          ? ("ACT_IF_MATCHED" as const)
          : documentExtraction.enabled || extractionTargets.length > 0
            ? ("EXTRACT_ONLY" as const)
            : ("NO_ACTION" as const),
    onAmbiguity:
      structuredRule.decisionPolicy.onAmbiguity !== "NO_ACTION"
        ? structuredRule.decisionPolicy.onAmbiguity
        : /\bapproval\b|\breview\b|\bconfirm\b/i.test(lower)
          ? ("REQUIRE_APPROVAL" as const)
          : ("NO_ACTION" as const),
    onMissingEvidence:
      structuredRule.decisionPolicy.onMissingEvidence !== "NO_ACTION"
        ? structuredRule.decisionPolicy.onMissingEvidence
        : /\bnull\b|\bblank\b|\bempty\b|\bnot found\b/i.test(lower)
          ? ("RETURN_NULL" as const)
          : documentExtraction.enabled || extractionTargets.length > 0
            ? ("NO_EXTRACTION" as const)
            : ("NO_ACTION" as const),
    minActionEvidenceCount: structuredRule.decisionPolicy.minActionEvidenceCount,
    minExtractionEvidenceCount: structuredRule.decisionPolicy.minExtractionEvidenceCount,
    preferNoAction: true,
    markUncertainBelowConfidence: structuredRule.decisionPolicy.markUncertainBelowConfidence
  };
  const parsedIntent = {
    category: parsedIntentCategory,
    summary:
      structuredRule.parsedIntent.summary ||
      normalizeWhitespace(
        [
          parsedIntentCategory === "EXTRACTION" || parsedIntentCategory === "MIXED"
            ? `Inspect ${appliesTo.attachmentRequired ? "matched files or attachments" : "the message"} for requested evidence.`
            : null,
          actions.length > 0 ? `Only allow ${actions.map((action) => action.type).join(", ")} when the rule is satisfied.` : null,
          noActionConditions.length > 0 ? "Prefer no action whenever a blocking condition is triggered." : null
        ]
          .filter(Boolean)
          .join(" ")
      ),
    goals:
      structuredRule.parsedIntent.goals.length > 0
        ? structuredRule.parsedIntent.goals
        : uniqueStrings([
            ...extractionTargets.map((target) => `Extract ${target.label}`),
            ...actions.map((action) => `Allow ${action.type}`)
          ]),
    conditional:
      structuredRule.parsedIntent.conditional || conditions.length > 0 || noActionConditions.length > 0,
    negativeInstructions: uniqueStrings([
      ...structuredRule.parsedIntent.negativeInstructions,
      ...(/\bdo not act\b|\bdo nothing\b/i.test(lower) ? ["Prefer no action when support is insufficient."] : []),
      ...(/\bdo not guess\b|\bwithout guessing\b/i.test(lower) ? ["Never infer missing facts without evidence."] : [])
    ]),
    mixedBehavior:
      structuredRule.parsedIntent.mixedBehavior ||
      (actions.length > 0 && (documentExtraction.enabled || extractionTargets.length > 0))
  };
  const approvalRequired =
    structuredRule.approvalRequired ||
    actions.some((action) => action.humanApprovalRequired) ||
    actionsForbidden.length > 0;
  const ambiguityWarnings = uniqueStrings([
    ...structuredRule.ambiguityWarnings,
    ...(conditions.length === 0 &&
    !/\balways\b|\bevery\b|\ball\b|\bdo nothing\b|\bno action\b/i.test(lower)
      ? ["No explicit condition was detected, so the rule may apply broadly."]
      : [])
  ]);

  const enriched = structuredRuleSchema.parse({
    ...structuredRule,
    originalRuleText: structuredRule.originalRuleText ?? naturalLanguage,
    parsedIntent,
    appliesTo,
    sourcesToInspect:
      structuredRule.sourcesToInspect.length > 0
        ? structuredRule.sourcesToInspect
        : uniqueStrings([
            "email.body",
            appliesTo.attachmentRequired ? "attachments.text" : undefined,
            documentExtraction.mode === "multi_row" ? "attachments.tables" : undefined,
            appliesTo.threadAware ? "thread.history" : undefined,
            actions.some((action) => action.type === "ANSWER_WITH_KNOWLEDGE") ? "knowledge_base" : undefined
          ].filter((value): value is StructuredRule["sourcesToInspect"][number] => Boolean(value))),
    conditions,
    requiredEvidence,
    extractionTargets,
    requiresDocumentExtraction:
      structuredRule.requiresDocumentExtraction || documentExtraction.enabled,
    documentExtraction,
    extractionTasks:
      structuredRule.extractionTasks.length > 0
        ? structuredRule.extractionTasks
        : extractionTargets.map((target) => ({
            id: target.id,
            target: target.key,
            instructions: `Extract ${target.label} conservatively. Return null when evidence is missing.`,
            outputType: target.outputType === "table" ? "table" : target.outputType,
            required: target.required
          })),
    actionsAllowed,
    actionsRequired,
    actionsForbidden,
    actions,
    decisionPolicy,
    noActionConditions,
    riskLevel: structuredRule.riskLevel ?? detectPriorityRisk(actions.map((action) => action.type)),
    approvalRequired,
    ambiguityWarnings,
    conflictHints: uniqueStrings([...structuredRule.conflictHints, ...ambiguityWarnings]),
    safetyNotes: uniqueStrings([
      ...structuredRule.safetyNotes,
      "Use evidence from the inspected email, thread, and files only.",
      "Return null, no_extraction, or no_action when the requested support is missing."
    ])
  });

  return {
    ...enriched,
    rulePreview: buildPolicyPreview(enriched)
  };
}

function normalizeRuleOutput(result: z.infer<typeof parseRuleResultSchema>, naturalLanguage: string) {
  const enriched = enrichStructuredRule(
    {
      ...result.structuredRule,
      originalRuleText: naturalLanguage,
      name: result.structuredRule.name?.trim() || naturalLanguage.slice(0, 140),
      parsedConfidence: result.parsedConfidence ?? result.structuredRule.parsedConfidence
    },
    naturalLanguage
  );

  return {
    structuredRule: enriched,
    warnings: [...result.warnings],
    ambiguityWarnings: [...result.ambiguityWarnings],
    validationStatus: result.validationStatus,
    parsedConfidence: result.parsedConfidence ?? result.structuredRule.parsedConfidence
  };
}

function refineParsedRule(input: {
  result: z.infer<typeof parseRuleResultSchema>;
  naturalLanguage: string;
  knownLabels?: string[];
}) {
  const normalized = normalizeRuleOutput(input.result, input.naturalLanguage);
  const warnings = [...normalized.warnings];
  const ambiguityWarnings = uniqueStrings([
    ...normalized.ambiguityWarnings,
    ...normalized.structuredRule.ambiguityWarnings
  ]);
  let parsedConfidence = normalized.parsedConfidence;

  if (normalized.structuredRule.actions.length === 0 && normalized.structuredRule.extractionTargets.length === 0) {
    warnings.push("No explicit action or extraction target was detected.");
    parsedConfidence -= 0.08;
  }

  if (
    normalized.structuredRule.actions.some((action) => action.type === "APPLY_LABEL") &&
    !normalized.structuredRule.actions.some(
      (action) => action.type === "APPLY_LABEL" && typeof action.config.label === "string" && action.config.label.trim()
    )
  ) {
    warnings.push("Label action is missing an explicit label name.");
    parsedConfidence -= 0.12;
  }

  if (
    normalized.structuredRule.actions.some((action) => action.type === "FORWARD") &&
    normalized.structuredRule.actions.some(
      (action) => action.type === "FORWARD" && Array.isArray(action.config.to) && action.config.to.length === 0
    )
  ) {
    ambiguityWarnings.push("Forward action has no explicit recipient.");
    parsedConfidence -= 0.12;
  }

  if (input.knownLabels?.length) {
    for (const action of normalized.structuredRule.actions.filter((item) => item.type === "APPLY_LABEL")) {
      const label = typeof action.config.label === "string" ? action.config.label.trim() : "";
      if (label && !input.knownLabels.some((known) => known.toLowerCase() === label.toLowerCase())) {
        warnings.push(`Label "${label}" is not in the known workspace labels.`);
        parsedConfidence -= 0.04;
      }
    }
  }

  if (normalized.structuredRule.parsedIntent.category === "OTHER") {
    ambiguityWarnings.push("The parser could not confidently determine the rule intent.");
    parsedConfidence -= 0.08;
  }

  const refinedConfidence = clampConfidence(parsedConfidence);
  const validationStatus =
    refinedConfidence < 0.55 || ambiguityWarnings.length >= 3
      ? ("INVALID" as const)
      : warnings.length > 0 || ambiguityWarnings.length > 0 || normalized.validationStatus !== "VALID"
        ? ("WARNING" as const)
        : ("VALID" as const);

  return {
    structuredRule: {
      ...normalized.structuredRule,
      parsedConfidence: refinedConfidence,
      ambiguityWarnings: uniqueStrings([
        ...normalized.structuredRule.ambiguityWarnings,
        ...ambiguityWarnings
      ]),
      rulePreview: buildPolicyPreview(normalized.structuredRule)
    },
    warnings: uniqueStrings(warnings),
    ambiguityWarnings: uniqueStrings(ambiguityWarnings),
    validationStatus,
    parsedConfidence: refinedConfidence
  };
}

function heuristicStructuredRule(naturalLanguage: string): StructuredRule {
  const documentExtraction = detectDocumentExtraction(naturalLanguage) ?? {
    enabled: false,
    mode: "inferred" as const,
    documentTypes: [],
    fields: [],
    conditions: {
      attachmentKeywords: [],
      requiresAttachments: true,
      overdueOnly: false
    }
  };
  const actions = detectActions(naturalLanguage);
  const conditions = detectConditions(naturalLanguage);
  const noActionConditions = detectNoActionConditions(naturalLanguage);
  const extractionTargets = (documentExtraction.fields ?? []).map((field) => ({
    id: field.id,
    key: field.key,
    label: field.label,
    outputType: field.outputType as StructuredRule["extractionTargets"][number]["outputType"],
    required: false,
    nullWhenMissing: true,
    evidenceRequired: true,
    sourceHints: ["attachments.text"] as StructuredRule["sourcesToInspect"]
  }));
  const sourcesToInspect = uniqueStrings([
    "email.body",
    conditions.some((condition) => condition.field.startsWith("attachment.")) || documentExtraction.enabled
      ? "attachments.text"
      : undefined,
    documentExtraction.mode === "multi_row" ? "attachments.tables" : undefined,
    conditions.some((condition) => condition.field.startsWith("thread.")) ? "thread.history" : undefined,
    actions.some((action) => action.type === "ANSWER_WITH_KNOWLEDGE") ? "knowledge_base" : undefined
  ].filter((value): value is StructuredRule["sourcesToInspect"][number] => Boolean(value)));
  const rule = structuredRuleSchema.parse({
    schemaVersion: "supreme-ai.rule.v1",
    name: naturalLanguage.slice(0, 140),
    originalRuleText: naturalLanguage,
    trigger: {
      event: "email.received",
      emailProfileIds: [],
      runMode: "LIVE"
    },
    enabled: !/\bdisable\b/i.test(naturalLanguage),
    dryRunOnly: /\bdry run\b|\bsimulate only\b/i.test(naturalLanguage),
    priority: 100,
    sourcesToInspect,
    conditions,
    requiredEvidence: [],
    extractionTargets,
    requiresDocumentExtraction: documentExtraction.enabled,
    documentExtraction,
    extractionTasks: [],
    actionsAllowed: [],
    actionsRequired: [],
    actionsForbidden: [],
    actions,
    noActionConditions,
    riskLevel: detectPriorityRisk(actions.map((action) => action.type)),
    approvalRequired: actions.some((action) => action.humanApprovalRequired),
    parsedConfidence: 0.8,
    ambiguityWarnings: [],
    conflictHints: [],
    safetyNotes: [],
    testCases: []
  });

  return enrichStructuredRule(rule, naturalLanguage);
}

function validateStructuredRule(structuredRule: StructuredRule) {
  const warnings: string[] = [];

  if (structuredRule.actionsRequired.some((action) => structuredRule.actionsForbidden.includes(action))) {
    warnings.push("The rule both requires and forbids the same action.");
  }

  if (
    structuredRule.requiresDocumentExtraction &&
    structuredRule.documentExtraction.fields.length === 0 &&
    structuredRule.extractionTargets.length === 0
  ) {
    warnings.push("Document extraction rules must include at least one named extraction target.");
  }

  if (
    structuredRule.actions.some(
      (action) =>
        action.type === "CREATE_DRAFT" ||
        action.type === "REPLY" ||
        action.type === "REPLY_ALL" ||
        action.type === "FORWARD"
    ) &&
    !structuredRule.approvalRequired
  ) {
    warnings.push("Outbound drafting or reply actions should require approval.");
  }

  return uniqueStrings(warnings);
}

export async function parseNaturalLanguageRule(input: {
  workspaceId: string;
  naturalLanguage: string;
  knownLabels?: string[];
  workspaceContext?: string;
}) {
  const provider = new OpenRouterProvider();

  if (process.env.OPENROUTER_API_KEY) {
    try {
      const route = await resolveModelRoute(input.workspaceId, "RULE_PARSING");
      const { result } = await provider.chatSchema(
        {
          route,
          preferDemoModel: false,
          messages: [
            {
              role: "system",
              content: ruleParserPrompt.system
            },
            {
              role: "user",
              content: ruleParserPrompt.buildUserPrompt({
                naturalLanguage: input.naturalLanguage,
                knownLabels: input.knownLabels,
                workspaceContext: input.workspaceContext
              })
            }
          ]
        },
        parseRuleResultSchema
      );

      const refined = refineParsedRule({
        result: {
          ...result,
          structuredRule: structuredRuleSchema.parse(result.structuredRule),
          warnings: result.warnings ?? [],
          ambiguityWarnings: result.ambiguityWarnings ?? [],
          validationStatus: result.validationStatus ?? "VALID",
          parsedConfidence: result.parsedConfidence ?? result.structuredRule.parsedConfidence ?? 0.8
        },
        naturalLanguage: input.naturalLanguage,
        knownLabels: input.knownLabels
      });

      if (refined.validationStatus !== "INVALID" && refined.parsedConfidence >= 0.58) {
        return {
          ...refined,
          warnings: uniqueStrings([
            ...refined.warnings,
            ...validateStructuredRule(refined.structuredRule)
          ]),
          ambiguityWarnings: refined.ambiguityWarnings ?? [],
          parsedConfidence: refined.parsedConfidence
        };
      }
    } catch {
      // Fall through to heuristic parsing.
    }
  }

  const structuredRule = heuristicStructuredRule(input.naturalLanguage);
  const heuristicResult = refineParsedRule({
    result: {
      structuredRule,
      warnings: [],
      ambiguityWarnings: structuredRule.ambiguityWarnings,
      validationStatus: structuredRule.ambiguityWarnings.length > 0 ? "WARNING" : "VALID",
      parsedConfidence: structuredRule.parsedConfidence
    },
    naturalLanguage: input.naturalLanguage,
    knownLabels: input.knownLabels
  });
  const warnings = validateStructuredRule(heuristicResult.structuredRule);

  return {
    structuredRule: heuristicResult.structuredRule,
    warnings: uniqueStrings([
      ...heuristicResult.warnings,
      ...warnings,
      "Used deterministic fallback parsing because the AI parse was unavailable or not grounded enough."
    ]),
    ambiguityWarnings: heuristicResult.ambiguityWarnings ?? [],
    validationStatus:
      heuristicResult.validationStatus === "INVALID" || warnings.length > 0
        ? ("WARNING" as const)
        : heuristicResult.validationStatus,
    parsedConfidence: heuristicResult.parsedConfidence
  };
}
