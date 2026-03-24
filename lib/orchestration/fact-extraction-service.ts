import {
  createAttachmentEvidence,
  createBodyEvidence
} from "@/lib/orchestration/email-ingestion-service";
import { daysUntil, parseFlexibleDate, toIsoDate } from "@/lib/utils/dates";
import {
  EmailIntentResult,
  ExtractedEmailFacts
} from "@/types/domain";
import {
  AttachmentUnderstandingRecord,
  EmailUnderstandingRecord,
  ExtractedFactRecord,
  NormalizedEmailRecord,
  ThreadAnalysisRecord
} from "@/types/orchestration";

function addFact(
  facts: ExtractedFactRecord[],
  fact: ExtractedFactRecord,
  dedupeKey = `${fact.key}:${String(fact.value)}`
) {
  const existing = facts.find((item) => `${item.key}:${String(item.value)}` === dedupeKey);
  if (!existing) {
    facts.push(fact);
  }
}

function deterministicFactsFromEmail(
  email: NormalizedEmailRecord,
  understanding: EmailUnderstandingRecord,
  attachments: AttachmentUnderstandingRecord[],
  threadAnalysis?: ThreadAnalysisRecord
) {
  const facts: ExtractedFactRecord[] = [];
  const text = `${email.subject}\n${email.bodyText}`;

  const amountMatches = Array.from(
    text.matchAll(
      /\b(?:EUR|USD)\s?(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s?(EUR|USD|euros?|dollars?)\b|€\s?(\d+(?:[.,]\d+)?)|\$\s?(\d+(?:[.,]\d+)?)/gi
    )
  );

  for (const match of amountMatches.slice(0, 4)) {
    const currency = /EUR|€|euro/i.test(match[0]) ? "EUR" : "USD";
    const value = Number((match[1] ?? match[2] ?? match[4] ?? match[5] ?? "0").replace(",", "."));

    addFact(facts, {
      key: "invoice_amount",
      label: "Invoice amount",
      type: "number",
      value,
      confidence: 0.9,
      deterministic: true,
      disputed: false,
      evidence: [createBodyEvidence(email, match[0])]
    });

    addFact(facts, {
      key: "currency",
      label: "Currency",
      type: "string",
      value: currency,
      confidence: 0.95,
      deterministic: true,
      disputed: false,
      evidence: [createBodyEvidence(email, match[0])]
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

    const key = /due|deadline/i.test(text) ? "due_date" : "mentioned_date";
    addFact(facts, {
      key,
      label: key === "due_date" ? "Due date" : "Mentioned date",
      type: "date",
      value: toIsoDate(parsed),
      confidence: 0.84,
      deterministic: true,
      disputed: false,
      evidence: [createBodyEvidence(email, dateValue)]
    });

    addFact(facts, {
      key: "deadline_proximity_days",
      label: "Deadline proximity days",
      type: "number",
      value: daysUntil(parsed),
      confidence: 0.82,
      deterministic: true,
      disputed: false,
      evidence: [createBodyEvidence(email, dateValue)]
    });
  }

  addFact(facts, {
    key: "vip_flag",
    label: "VIP flag",
    type: "boolean",
    value:
      understanding.customerType === "vip" ||
      email.labels.some((label) => label.toLowerCase().includes("vip")),
    confidence: 0.86,
    deterministic: true,
    disputed: false,
    evidence: [createBodyEvidence(email, email.labels.join(", ") || email.subject)]
  });

  addFact(facts, {
    key: "complaint_detected",
    label: "Complaint detected",
    type: "boolean",
    value: understanding.complaintDetected,
    confidence: understanding.complaintDetected ? 0.88 : 0.75,
    deterministic: true,
    disputed: false,
    evidence: [createBodyEvidence(email, email.bodyText)]
  });

  addFact(facts, {
    key: "urgency",
    label: "Urgency",
    type: "string",
    value: understanding.urgency,
    confidence: 0.8,
    deterministic: true,
    disputed: false,
    evidence: [createBodyEvidence(email, email.bodyText)]
  });

  addFact(facts, {
    key: "sentiment",
    label: "Sentiment",
    type: "string",
    value: understanding.sentiment,
    confidence: 0.8,
    deterministic: true,
    disputed: false,
    evidence: [createBodyEvidence(email, email.bodyText)]
  });

  addFact(facts, {
    key: "requested_action",
    label: "Requested action",
    type: "string",
    value: understanding.requestedAction,
    confidence: 0.8,
    deterministic: true,
    disputed: false,
    evidence: [createBodyEvidence(email, email.bodyText)]
  });

  if (threadAnalysis) {
    addFact(facts, {
      key: "thread_follow_up",
      label: "Thread follow-up detected",
      type: "boolean",
      value: threadAnalysis.followUpDetected,
      confidence: 0.88,
      deterministic: true,
      disputed: false,
      evidence: [createBodyEvidence(email, threadAnalysis.summary)]
    });

    addFact(facts, {
      key: "thread_repeated_issue",
      label: "Repeated issue detected",
      type: "boolean",
      value: threadAnalysis.repeatedIssueDetected,
      confidence: 0.84,
      deterministic: true,
      disputed: false,
      evidence: [createBodyEvidence(email, threadAnalysis.summary)]
    });

    addFact(facts, {
      key: "thread_already_handled",
      label: "Thread already handled",
      type: "boolean",
      value: threadAnalysis.alreadyHandled,
      confidence: 0.9,
      deterministic: true,
      disputed: false,
      evidence: [createBodyEvidence(email, threadAnalysis.summary)]
    });
  }

  if (/battery|lithium/i.test(text)) {
    addFact(facts, {
      key: "shipment_item",
      label: "Shipment item",
      type: "string",
      value: "battery",
      confidence: 0.9,
      deterministic: true,
      disputed: false,
      evidence: [createBodyEvidence(email, "battery")]
    });
  }

  for (const attachment of attachments) {
    for (const fact of attachment.keyFacts) {
      addFact(facts, fact);
    }

    addFact(facts, {
      key: "file_document_type",
      label: "Document type",
      type: "string",
      value: attachment.documentType,
      confidence: 0.86,
      deterministic: true,
      disputed: false,
      evidence:
        attachment.evidence.length > 0
          ? attachment.evidence
          : [createAttachmentEvidence(email.attachments.find((item) => item.id === attachment.attachmentId)!, attachment.summary)]
    });
  }

  return facts;
}

function toLegacyFacts(
  facts: ExtractedFactRecord[],
  understanding: EmailUnderstandingRecord
): ExtractedEmailFacts {
  const amountFacts = facts.filter((fact) => fact.key === "invoice_amount");
  const currencyFact = facts.find((fact) => fact.key === "currency")?.value;
  const dateFacts = facts.filter((fact) => fact.type === "date");

  return {
    entities: {
      customerType: [understanding.customerType],
      requestedAction: [understanding.requestedAction]
    },
    amounts: amountFacts.map((fact) => ({
      currency: String(currencyFact ?? "EUR"),
      value: Number(fact.value ?? 0),
      confidence: fact.confidence,
      citations: fact.evidence.map((evidence) => ({
        sourceType: evidence.sourceType === "email_attachment" ? "attachment" : "email_body",
        sourceId: evidence.sourceId,
        excerpt: evidence.snippet
      }))
    })),
    dates: dateFacts.map((fact) => ({
      label: fact.label,
      isoDate: String(fact.value),
      confidence: fact.confidence,
      citations: fact.evidence.map((evidence) => ({
        sourceType: evidence.sourceType === "email_attachment" ? "attachment" : "email_body",
        sourceId: evidence.sourceId,
        excerpt: evidence.snippet
      }))
    })),
    riskSignals: [
      understanding.complaintDetected ? "negative-tone" : null,
      understanding.urgency === "high" || understanding.urgency === "critical" ? "urgency" : null,
      understanding.customerType === "vip" ? "vip" : null
    ].filter((value): value is string => Boolean(value)),
    questionsAsked: [`${understanding.requestedAction}?`]
  };
}

export async function extractFactsForOrchestration(input: {
  email: NormalizedEmailRecord;
  understanding: EmailUnderstandingRecord;
  attachments: AttachmentUnderstandingRecord[];
  threadAnalysis?: ThreadAnalysisRecord;
}): Promise<{
  facts: ExtractedFactRecord[];
  legacyFacts: ExtractedEmailFacts;
  legacyIntent: EmailIntentResult;
}> {
  const facts = deterministicFactsFromEmail(
    input.email,
    input.understanding,
    input.attachments,
    input.threadAnalysis
  );

  const legacyIntent: EmailIntentResult = {
    primaryIntent: input.understanding.primaryIntent,
    secondaryIntents: input.understanding.secondaryIntents,
    tone: input.understanding.urgency === "critical" ? "urgent" : input.understanding.sentiment,
    businessDomain:
      input.understanding.businessDomain === "finance" ||
      input.understanding.businessDomain === "contracts" ||
      input.understanding.businessDomain === "sales" ||
      input.understanding.businessDomain === "support" ||
      input.understanding.businessDomain === "shipping" ||
      input.understanding.businessDomain === "legal"
        ? input.understanding.businessDomain
        : "other",
    confidence: input.understanding.confidence,
    reasons: input.understanding.reasons
  };

  return {
    facts,
    legacyFacts: toLegacyFacts(facts, input.understanding),
    legacyIntent
  };
}
