import { StructuredRule } from "@/lib/rules/schema";
import { isWithinDays, parseFlexibleDate } from "@/lib/utils/dates";
import { normalizeWhitespace, uniqueStrings } from "@/lib/utils/text";
import { EmailContentRecord, ExtractedEmailFacts } from "@/types/domain";
import { EvidenceRecord } from "@/types/orchestration";

type EvidenceCandidate = {
  value: string | number | boolean;
  evidence: EvidenceRecord;
};

export interface EvaluatedConditionRecord {
  conditionId: string;
  field: StructuredRule["conditions"][number]["field"];
  matched: boolean;
  reason: string;
  actualValues: Array<string | number | boolean>;
  evidence: EvidenceRecord[];
}

export interface EvaluatedNoActionConditionRecord {
  id: string;
  description: string;
  triggered: boolean;
  reasonCode: StructuredRule["noActionConditions"][number]["reasonCode"];
  evidence: EvidenceRecord[];
}

export interface EvaluatedRequirementRecord {
  id: string;
  description: string;
  requiredFor: StructuredRule["requiredEvidence"][number]["requiredFor"];
  satisfied: boolean;
  reason: string;
}

export interface EvaluatedActionEligibilityRecord {
  actionId: string;
  actionType: StructuredRule["actions"][number]["type"];
  eligible: boolean;
  reason: string;
  evidenceCount: number;
}

export interface EvaluatedExtractionTargetRecord {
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
  matchedConditions: EvaluatedConditionRecord[];
  failedConditions: EvaluatedConditionRecord[];
  noActionConditions: EvaluatedNoActionConditionRecord[];
  requiredEvidence: EvaluatedRequirementRecord[];
  actionEligibility: EvaluatedActionEligibilityRecord[];
  extractionEligibility: EvaluatedExtractionTargetRecord[];
  supportingEvidence: EvidenceRecord[];
}

function normalize(value: string) {
  return normalizeWhitespace(value).toLowerCase();
}

function toDomain(value: string) {
  const parts = value.toLowerCase().split("@");
  return parts.length === 2 ? parts[1] ?? "" : "";
}

function inferAttachmentDocumentType(attachment: EmailContentRecord["attachments"][number]) {
  const filename = attachment.filename.toLowerCase();
  const mimeType = attachment.mimeType.toLowerCase();
  const text = `${attachment.filename}\n${attachment.extractedText ?? ""}`.toLowerCase();

  if (mimeType.includes("pdf") || filename.endsWith(".pdf")) {
    if (text.includes("invoice")) {
      return "invoice";
    }
    if (text.includes("contract") || text.includes("agreement")) {
      return "contract";
    }
    return "pdf";
  }

  if (mimeType.includes("sheet") || filename.endsWith(".xlsx") || filename.endsWith(".csv")) {
    return "spreadsheet";
  }

  if (mimeType.includes("word") || filename.endsWith(".docx")) {
    return text.includes("contract") ? "contract" : "docx";
  }

  if (text.includes("invoice")) {
    return "invoice";
  }

  return "document";
}

function createBodyEvidence(email: EmailContentRecord, snippet: string): EvidenceRecord {
  return {
    sourceType: "email_body",
    sourceId: email.envelope.id,
    sourceName: email.envelope.subject ?? "Email body",
    snippet: snippet.slice(0, 240),
    confidence: 0.9
  };
}

function createAttachmentEvidence(
  attachment: EmailContentRecord["attachments"][number],
  snippet: string
): EvidenceRecord {
  return {
    sourceType: "email_attachment",
    sourceId: attachment.id,
    sourceName: attachment.filename,
    snippet: snippet.slice(0, 240),
    confidence: 0.9
  };
}

function createMetadataEvidence(email: EmailContentRecord, snippet: string): EvidenceRecord {
  return {
    sourceType: "email_metadata",
    sourceId: email.envelope.id,
    sourceName: email.envelope.subject ?? "Email metadata",
    snippet: snippet.slice(0, 240),
    confidence: 0.82
  };
}

function boolCompare(actual: boolean, expected: unknown) {
  return typeof expected === "boolean" ? actual === expected : actual === true;
}

function stringIncludes(haystack: string, needle: string, caseSensitive: boolean) {
  return caseSensitive
    ? haystack.includes(needle)
    : haystack.toLowerCase().includes(needle.toLowerCase());
}

function compareCandidate(input: {
  actual: string | number | boolean;
  operator: StructuredRule["conditions"][number]["operator"];
  expected?: string | number | boolean | string[];
  caseSensitive: boolean;
}) {
  if (typeof input.actual === "boolean") {
    switch (input.operator) {
      case "equals":
      case "exists":
        return boolCompare(input.actual, input.expected);
      case "not_equals":
        return !boolCompare(input.actual, input.expected);
      default:
        return false;
    }
  }

  if (typeof input.actual === "number") {
    switch (input.operator) {
      case "greater_than":
        return input.actual > Number(input.expected ?? 0);
      case "greater_than_or_equal":
        return input.actual >= Number(input.expected ?? 0);
      case "less_than":
        return input.actual < Number(input.expected ?? 0);
      case "less_than_or_equal":
        return input.actual <= Number(input.expected ?? 0);
      case "equals":
        return input.actual === Number(input.expected ?? 0);
      case "not_equals":
        return input.actual !== Number(input.expected ?? 0);
      case "exists":
        return true;
      default:
        return false;
    }
  }

  const actual = String(input.actual);

  switch (input.operator) {
    case "contains":
      return stringIncludes(actual, String(input.expected ?? ""), input.caseSensitive);
    case "not_contains":
      return !stringIncludes(actual, String(input.expected ?? ""), input.caseSensitive);
    case "equals":
      return input.caseSensitive
        ? actual === String(input.expected ?? "")
        : actual.toLowerCase() === String(input.expected ?? "").toLowerCase();
    case "not_equals":
      return input.caseSensitive
        ? actual !== String(input.expected ?? "")
        : actual.toLowerCase() !== String(input.expected ?? "").toLowerCase();
    case "in_list":
      return Array.isArray(input.expected)
        ? input.expected.some((value) => stringIncludes(actual, String(value), input.caseSensitive))
        : false;
    case "exists":
      return actual.trim().length > 0;
    case "within_days": {
      const parsed = parseFlexibleDate(actual);
      return parsed ? isWithinDays(parsed, Number(input.expected ?? 0)) : false;
    }
    default:
      return false;
  }
}

function getCandidates(input: {
  email: EmailContentRecord;
  facts: ExtractedEmailFacts;
  field: StructuredRule["conditions"][number]["field"];
}): EvidenceCandidate[] {
  const { email, facts, field } = input;
  const bodyText = email.bodyText ?? "";
  const threadSummary =
    typeof email.metadata.threadSummary === "string" ? email.metadata.threadSummary : "";
  const threadFlags =
    email.metadata.threadFlags && typeof email.metadata.threadFlags === "object"
      ? (email.metadata.threadFlags as Record<string, unknown>)
      : {};

  switch (field) {
    case "email.subject":
      return [
        {
          value: email.envelope.subject ?? "",
          evidence: createMetadataEvidence(email, email.envelope.subject ?? "")
        }
      ];
    case "email.body":
      return bodyText
        ? [{ value: bodyText, evidence: createBodyEvidence(email, bodyText) }]
        : [];
    case "email.sender":
      return [
        {
          value: email.envelope.from.email,
          evidence: createMetadataEvidence(email, email.envelope.from.email)
        }
      ];
    case "email.from_domain":
      return [
        {
          value: toDomain(email.envelope.from.email),
          evidence: createMetadataEvidence(email, email.envelope.from.email)
        }
      ];
    case "email.to":
      return email.envelope.to.map((entry) => ({
        value: entry.email,
        evidence: createMetadataEvidence(email, entry.email)
      }));
    case "email.cc":
      return (email.envelope.cc ?? []).map((entry) => ({
        value: entry.email,
        evidence: createMetadataEvidence(email, entry.email)
      }));
    case "email.labels":
      return email.envelope.labels.map((label) => ({
        value: label,
        evidence: createMetadataEvidence(email, label)
      }));
    case "email.has_attachments":
      return [
        {
          value: email.attachments.length > 0,
          evidence: createMetadataEvidence(email, `${email.attachments.length} attachment(s)`)
        }
      ];
    case "attachment.mimeType":
      return email.attachments.map((attachment) => ({
        value: attachment.mimeType,
        evidence: createAttachmentEvidence(attachment, attachment.mimeType)
      }));
    case "attachment.filename":
      return email.attachments.map((attachment) => ({
        value: attachment.filename,
        evidence: createAttachmentEvidence(attachment, attachment.filename)
      }));
    case "attachment.extension":
      return email.attachments.map((attachment) => ({
        value: attachment.filename.split(".").pop() ?? "",
        evidence: createAttachmentEvidence(attachment, attachment.filename)
      }));
    case "attachment.document_type":
      return email.attachments.map((attachment) => ({
        value: inferAttachmentDocumentType(attachment),
        evidence: createAttachmentEvidence(
          attachment,
          `${attachment.filename} ${inferAttachmentDocumentType(attachment)}`
        )
      }));
    case "attachment.text":
    case "document.semantic_match":
      return email.attachments
        .filter((attachment) => Boolean(attachment.extractedText))
        .map((attachment) => ({
          value: attachment.extractedText ?? "",
          evidence: createAttachmentEvidence(attachment, attachment.extractedText ?? "")
        }));
    case "attachment.count":
      return [
        {
          value: email.attachments.length,
          evidence: createMetadataEvidence(email, `${email.attachments.length} attachment(s)`)
        }
      ];
    case "fact.amount":
      return facts.amounts.map((amount) => ({
        value: amount.value,
        evidence: {
          sourceType: amount.citations[0]?.sourceType === "attachment" ? "email_attachment" : "email_body",
          sourceId: amount.citations[0]?.sourceId ?? email.envelope.id,
          sourceName: amount.citations[0]?.sourceId ?? "Extracted amount",
          snippet: amount.citations[0]?.excerpt ?? String(amount.value),
          confidence: amount.confidence
        }
      }));
    case "fact.currency":
      return facts.amounts.map((amount) => ({
        value: amount.currency,
        evidence: {
          sourceType: amount.citations[0]?.sourceType === "attachment" ? "email_attachment" : "email_body",
          sourceId: amount.citations[0]?.sourceId ?? email.envelope.id,
          sourceName: amount.citations[0]?.sourceId ?? "Extracted currency",
          snippet: amount.citations[0]?.excerpt ?? amount.currency,
          confidence: amount.confidence
        }
      }));
    case "fact.date":
      return facts.dates.map((date) => ({
        value: date.isoDate,
        evidence: {
          sourceType: date.citations[0]?.sourceType === "attachment" ? "email_attachment" : "email_body",
          sourceId: date.citations[0]?.sourceId ?? email.envelope.id,
          sourceName: date.citations[0]?.sourceId ?? date.label,
          snippet: date.citations[0]?.excerpt ?? date.isoDate,
          confidence: date.confidence
        }
      }));
    case "fact.intent":
      return facts.questionsAsked.map((question) => ({
        value: question,
        evidence: createBodyEvidence(email, question)
      }));
    case "fact.sentiment":
      return [
        {
          value: facts.riskSignals.includes("negative-tone") ? "negative" : "neutral",
          evidence: createBodyEvidence(email, (bodyText || email.envelope.snippet) ?? "")
        }
      ];
    case "fact.entity":
      return Object.values(facts.entities)
        .flat()
        .map((entity) => ({
          value: entity,
          evidence: createBodyEvidence(email, entity)
        }));
    case "thread.summary":
      return threadSummary ? [{ value: threadSummary, evidence: createMetadataEvidence(email, threadSummary) }] : [];
    case "thread.follow_up_detected":
      return [
        {
          value: threadFlags.followUpDetected === true,
          evidence: createMetadataEvidence(email, threadSummary || "Thread follow-up flag")
        }
      ];
    case "thread.repeated_issue_detected":
      return [
        {
          value: threadFlags.repeatedIssueDetected === true,
          evidence: createMetadataEvidence(email, threadSummary || "Repeated issue flag")
        }
      ];
    case "thread.already_handled":
      return [
        {
          value: threadFlags.alreadyHandled === true,
          evidence: createMetadataEvidence(email, threadSummary || "Already handled flag")
        }
      ];
    default:
      return [];
  }
}

function evaluateCondition(input: {
  email: EmailContentRecord;
  facts: ExtractedEmailFacts;
  condition: StructuredRule["conditions"][number];
}): EvaluatedConditionRecord {
  const candidates = getCandidates({
    email: input.email,
    facts: input.facts,
    field: input.condition.field
  });
  const matchedCandidates = candidates.filter((candidate) =>
    compareCandidate({
      actual: candidate.value,
      operator: input.condition.operator,
      expected: input.condition.value,
      caseSensitive: input.condition.caseSensitive
    })
  );

  return {
    conditionId: input.condition.id,
    field: input.condition.field,
    matched: matchedCandidates.length > 0,
    reason:
      matchedCandidates.length > 0
        ? `Matched ${input.condition.field}.`
        : `No evidence satisfied ${input.condition.field} ${input.condition.operator}.`,
    actualValues: candidates.map((candidate) => candidate.value),
    evidence: matchedCandidates.map((candidate) => candidate.evidence)
  };
}

function evaluateRequiredEvidence(input: {
  email: EmailContentRecord;
  facts: ExtractedEmailFacts;
  requirement: StructuredRule["requiredEvidence"][number];
}): EvaluatedRequirementRecord {
  const attachmentCount = input.email.attachments.length;
  const hasFacts =
    input.facts.amounts.length > 0 ||
    input.facts.dates.length > 0 ||
    Object.values(input.facts.entities).some((items) => items.length > 0);

  let satisfied = false;
  let reason = "Required evidence was not found.";

  switch (input.requirement.source) {
    case "email":
      satisfied = Boolean(input.email.bodyText || input.email.envelope.subject);
      reason = satisfied ? "Email content is available." : "Email content is missing.";
      break;
    case "thread":
      satisfied = typeof input.email.metadata.threadSummary === "string" && input.email.metadata.threadSummary.length > 0;
      reason = satisfied ? "Thread evidence is available." : "Thread evidence is missing.";
      break;
    case "attachment":
    case "document":
    case "spreadsheet":
      satisfied = attachmentCount >= input.requirement.minCount;
      reason = satisfied ? "Required attachment evidence is present." : "Required attachment evidence is missing.";
      break;
    case "fact":
      satisfied = hasFacts;
      reason = satisfied ? "Structured fact evidence is present." : "Structured fact evidence is missing.";
      break;
    case "knowledge_base":
      satisfied = true;
      reason = "Knowledge grounding is deferred until retrieval and planning.";
      break;
    case "metadata":
      satisfied = true;
      reason = "Email metadata is available.";
      break;
    default:
      break;
  }

  return {
    id: input.requirement.id,
    description: input.requirement.description,
    requiredFor: input.requirement.requiredFor,
    satisfied,
    reason
  };
}

function evaluateNoActionCondition(input: {
  email: EmailContentRecord;
  facts: ExtractedEmailFacts;
  condition: StructuredRule["noActionConditions"][number];
}): EvaluatedNoActionConditionRecord {
  const evaluated = input.condition.conditions.map((condition) =>
    evaluateCondition({
      email: input.email,
      facts: input.facts,
      condition
    })
  );
  const triggered = evaluated.length > 0 && evaluated.every((condition) => condition.matched);

  return {
    id: input.condition.id,
    description: input.condition.description,
    triggered,
    reasonCode: input.condition.reasonCode,
    evidence: evaluated.flatMap((condition) => condition.evidence)
  };
}

function coalesceKeywordConditions(conditions: StructuredRule["conditions"]) {
  const groupedKeywords = conditions.filter(
    (condition) =>
      condition.field === "email.body" &&
      condition.operator === "contains" &&
      condition.id.startsWith("body-keyword-") &&
      typeof condition.value === "string"
  );

  if (groupedKeywords.length <= 1) {
    return conditions;
  }

  const firstKeywordCondition = groupedKeywords[0];
  if (!firstKeywordCondition) {
    return conditions;
  }

  return [
    {
      id: "body-keyword-any",
      field: firstKeywordCondition.field,
      operator: "in_list" as const,
      value: uniqueStrings(groupedKeywords.map((condition) => String(condition.value))),
      caseSensitive: firstKeywordCondition.caseSensitive,
      confidenceThreshold: firstKeywordCondition.confidenceThreshold
    },
    ...conditions.filter(
      (condition) =>
        !(
          condition.field === "email.body" &&
          condition.operator === "contains" &&
          condition.id.startsWith("body-keyword-") &&
          typeof condition.value === "string"
        )
    )
  ];
}

export function evaluateStructuredRule(input: {
  rule: StructuredRule;
  email: EmailContentRecord;
  facts: ExtractedEmailFacts;
  ruleId?: string;
}): RuleEvaluationRecord {
  const effectiveConditions = coalesceKeywordConditions(input.rule.conditions);
  const matchedConditions = effectiveConditions
    .map((condition) =>
      evaluateCondition({
        email: input.email,
        facts: input.facts,
        condition
      })
    )
    .filter((condition) => condition.matched);
  const failedConditions = effectiveConditions
    .map((condition) =>
      evaluateCondition({
        email: input.email,
        facts: input.facts,
        condition
      })
    )
    .filter((condition) => !condition.matched);
  const noActionConditions = input.rule.noActionConditions.map((condition) =>
    evaluateNoActionCondition({
      email: input.email,
      facts: input.facts,
      condition
    })
  );
  const requiredEvidence = input.rule.requiredEvidence.map((requirement) =>
    evaluateRequiredEvidence({
      email: input.email,
      facts: input.facts,
      requirement
    })
  );
  const missingEvidence = requiredEvidence
    .filter((requirement) => !requirement.satisfied)
    .map((requirement) => requirement.description);
  const ruleMatched = input.rule.enabled && failedConditions.length === 0;
  const noActionTriggered = noActionConditions.filter((condition) => condition.triggered);
  const ambiguityWarnings = uniqueStrings([
    ...input.rule.ambiguityWarnings,
    ...input.rule.conflictHints
  ]);
  const ambiguityTriggered =
    ambiguityWarnings.length > 0 &&
    input.rule.parsedConfidence < input.rule.decisionPolicy.markUncertainBelowConfidence;
  const evidenceSufficient =
    requiredEvidence.filter((requirement) => requirement.requiredFor === "MATCH").every((requirement) => requirement.satisfied);
  const extractionRequirementsSatisfied = requiredEvidence
    .filter((requirement) => requirement.requiredFor === "MATCH" || requirement.requiredFor === "EXTRACTION")
    .every((requirement) => requirement.satisfied);
  const actionRequirementsSatisfied = requiredEvidence
    .filter(
      (requirement) =>
        requirement.requiredFor === "MATCH" ||
        requirement.requiredFor === "ACTION" ||
        requirement.requiredFor === "REPLY"
    )
    .every((requirement) => requirement.satisfied);
  const extractionEligible =
    (input.rule.extractionTargets.length > 0 || input.rule.requiresDocumentExtraction) &&
    ruleMatched &&
    noActionTriggered.length === 0 &&
    extractionRequirementsSatisfied;
  const actionEligibility = input.rule.actions.map((action) => {
    if (input.rule.actionsForbidden.includes(action.type)) {
      return {
        actionId: action.id,
        actionType: action.type,
        eligible: false,
        reason: `${action.type} is explicitly forbidden by the rule.`,
        evidenceCount: matchedConditions.flatMap((condition) => condition.evidence).length
      };
    }

    if (!ruleMatched) {
      return {
        actionId: action.id,
        actionType: action.type,
        eligible: false,
        reason: "The rule conditions did not match.",
        evidenceCount: 0
      };
    }

    if (noActionTriggered.length > 0) {
      return {
        actionId: action.id,
        actionType: action.type,
        eligible: false,
        reason: noActionTriggered[0]?.description ?? "A no-action condition was triggered.",
        evidenceCount: matchedConditions.flatMap((condition) => condition.evidence).length
      };
    }

    if (!actionRequirementsSatisfied) {
      return {
        actionId: action.id,
        actionType: action.type,
        eligible: false,
        reason: "Required evidence for the action is missing.",
        evidenceCount: matchedConditions.flatMap((condition) => condition.evidence).length
      };
    }

    if (
      matchedConditions.flatMap((condition) => condition.evidence).length <
      input.rule.decisionPolicy.minActionEvidenceCount
    ) {
      return {
        actionId: action.id,
        actionType: action.type,
        eligible: false,
        reason: "Not enough evidence was found to support the action.",
        evidenceCount: matchedConditions.flatMap((condition) => condition.evidence).length
      };
    }

    return {
      actionId: action.id,
      actionType: action.type,
      eligible: true,
      reason: `${action.type} is allowed by the matched rule and evidence thresholds were met.`,
      evidenceCount: matchedConditions.flatMap((condition) => condition.evidence).length
    };
  });
  const extractionEligibility = input.rule.extractionTargets.map((target) => ({
    targetKey: target.key,
    eligible: extractionEligible,
    reason: extractionEligible
      ? `Extraction target ${target.label} may proceed with nulls for missing values.`
      : noActionTriggered[0]?.description ??
        (missingEvidence.length > 0
          ? "Required extraction evidence is missing."
          : "The rule did not qualify for extraction.")
  }));
  const shouldAct = actionEligibility.some((action) => action.eligible);
  const shouldExtract = extractionEligible;
  const reasons = uniqueStrings([
    ruleMatched ? "Rule conditions matched the available evidence." : "Rule conditions did not fully match.",
    ...matchedConditions.map((condition) => condition.reason),
    ...noActionTriggered.map((condition) => condition.description),
    ...(missingEvidence.length > 0 ? missingEvidence.map((item) => `${item} is missing.`) : [])
  ]);
  const supportingEvidence = uniqueStrings(
    matchedConditions.flatMap((condition) => condition.evidence.map((evidence) => JSON.stringify(evidence)))
  ).map((item) => JSON.parse(item) as EvidenceRecord);

  let outcome: RuleEvaluationRecord["outcome"] = "NO_ACTION";
  if (ambiguityTriggered && input.rule.decisionPolicy.onAmbiguity === "NO_ACTION") {
    outcome = "UNCERTAIN";
  } else if (!ruleMatched || noActionTriggered.length > 0) {
    outcome =
      input.rule.extractionTargets.length > 0 || input.rule.requiresDocumentExtraction
        ? "NO_EXTRACTION"
        : "NO_ACTION";
  } else if (shouldAct) {
    outcome = "ACTION";
  } else if (shouldExtract) {
    outcome = "EXTRACTION_ONLY";
  } else if (input.rule.extractionTargets.length > 0 || input.rule.requiresDocumentExtraction) {
    outcome = "NO_EXTRACTION";
  }

  const evaluationConfidence = Math.max(
    0,
    Math.min(
      1,
      input.rule.parsedConfidence -
        failedConditions.length * 0.05 -
        noActionTriggered.length * 0.04 -
        missingEvidence.length * 0.05
    )
  );

  return {
    ruleId: input.ruleId,
    ruleName: input.rule.name,
    ruleMatched,
    shouldAct,
    shouldExtract,
    evidenceSufficient,
    outcome,
    reasons,
    missingEvidence,
    ambiguityWarnings,
    evaluationConfidence,
    matchedConditions,
    failedConditions,
    noActionConditions,
    requiredEvidence,
    actionEligibility,
    extractionEligibility,
    supportingEvidence
  };
}

export function doesRuleEvaluateAsMatched(evaluation: RuleEvaluationRecord) {
  return evaluation.ruleMatched;
}
