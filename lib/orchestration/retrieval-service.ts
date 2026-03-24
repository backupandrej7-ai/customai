import { prisma } from "@/lib/db";
import { searchKnowledgeBase } from "@/lib/documents/document-repository";
import { listWorkspaceRules } from "@/lib/rules/rule-repository";
import { getEffectiveRuleMode } from "@/lib/rules/rule-mode";
import { StructuredRule } from "@/lib/rules/schema";
import { evaluateRuleMatch } from "@/lib/rules/rule-matcher";
import { tokenizeSearchTerms, uniqueStrings } from "@/lib/utils/text";
import { ExtractedEmailFacts } from "@/types/domain";
import {
  ExtractedFactRecord,
  MatchedRuleRecord,
  NormalizedEmailRecord,
  RetrievedContextRecord,
  ThreadAnalysisRecord
} from "@/types/orchestration";

function buildKnowledgeQuery(input: {
  email: NormalizedEmailRecord;
  understanding: { primaryIntent: string; businessDomain: string; requestedAction: string };
  facts: ExtractedFactRecord[];
}) {
  const factTerms = input.facts
    .filter((fact) => typeof fact.value === "string")
    .map((fact) => String(fact.value));

  return uniqueStrings(
    [
      input.understanding.primaryIntent.replace(/_/g, " "),
      `${input.understanding.businessDomain} ${input.understanding.requestedAction}`,
      ...tokenizeSearchTerms(input.email.subject),
      ...factTerms
    ]
      .join(" ")
      .split(/\s+/)
      .filter((term) => term.length > 2)
  )
    .slice(0, 12)
    .join(" ");
}

function buildLegacyFacts(
  facts: ExtractedFactRecord[],
  understanding: { customerType: string; requestedAction: string }
): ExtractedEmailFacts {
  return facts.reduce<ExtractedEmailFacts>(
    (accumulator, fact) => {
      if (fact.type === "number" && fact.key === "invoice_amount") {
        accumulator.amounts.push({
          currency: "EUR",
          value: Number(fact.value),
          confidence: fact.confidence,
          citations: fact.evidence.map((evidence) => ({
            sourceType: evidence.sourceType === "email_attachment" ? "attachment" : "email_body",
            sourceId: evidence.sourceId,
            excerpt: evidence.snippet
          }))
        });
      }

      if (fact.type === "date") {
        accumulator.dates.push({
          label: fact.label,
          isoDate: String(fact.value),
          confidence: fact.confidence,
          citations: fact.evidence.map((evidence) => ({
            sourceType: evidence.sourceType === "email_attachment" ? "attachment" : "email_body",
            sourceId: evidence.sourceId,
            excerpt: evidence.snippet
          }))
        });
      }

      if (fact.key === "vip_flag" && fact.value) {
        accumulator.entities.clientTier = ["VIP"];
      }

      if (fact.key === "sentiment" && fact.value === "negative") {
        accumulator.riskSignals.push("negative-tone");
      }

      if (fact.key === "urgency" && (fact.value === "high" || fact.value === "critical")) {
        accumulator.riskSignals.push("urgency");
      }

      return accumulator;
    },
    {
      entities: {
        customerType: [understanding.customerType],
        requestedAction: [understanding.requestedAction]
      },
      amounts: [],
      dates: [],
      riskSignals: [],
      questionsAsked: [`${understanding.requestedAction}?`]
    }
  );
}

function summarizeThreadAnalysis(input: {
  email: NormalizedEmailRecord;
  threadMessages: Array<{
    id: string;
    subject: string | null;
    snippet: string | null;
    fromAddress: string;
    receivedAt: Date;
  }>;
  priorRuns: Array<{
    id: string;
    summary: string | null;
    status: string;
    createdAt: Date;
  }>;
}): ThreadAnalysisRecord {
  const lowerBody = input.email.bodyText.toLowerCase();
  const lowerSubject = input.email.subject.toLowerCase();
  const followUpDetected =
    /\bfollow(?:ing)? up\b|\bchecking in\b|\bjust checking\b|\bany update\b/i.test(lowerBody) ||
    lowerSubject.startsWith("re:");
  const repeatedIssueDetected =
    input.threadMessages.some((item) => item.fromAddress.toLowerCase() === input.email.fromAddress.toLowerCase()) ||
    input.priorRuns.length > 1;
  const alreadyHandled = input.priorRuns.some((item) => item.status === "COMPLETED");

  return {
    messageCount: input.threadMessages.length + 1,
    priorMessageCount: input.threadMessages.length,
    followUpDetected,
    repeatedIssueDetected,
    alreadyHandled,
    summary: [
      input.threadMessages.length > 0
        ? `Thread has ${input.threadMessages.length} prior messages.`
        : "No prior thread messages were found.",
      followUpDetected ? "Current message looks like a follow-up." : "Current message does not look like a follow-up.",
      repeatedIssueDetected ? "The sender or issue appears repeatedly in this thread." : "No repeated issue signal was detected.",
      alreadyHandled ? "A prior completed processing run exists for this thread." : "No prior completed run exists for this thread."
    ].join(" ")
  };
}

export async function retrieveOrchestrationContext(input: {
  workspaceId: string;
  email: NormalizedEmailRecord;
  understanding: { primaryIntent: string; businessDomain: string; customerType: string; requestedAction: string };
  facts: ExtractedFactRecord[];
}) {
  const [rules, threadMessages, priorRuns] = await Promise.all([
    listWorkspaceRules(input.workspaceId),
    prisma.emailMessage
      .findMany({
        where: {
          workspaceId: input.workspaceId,
          threadExternalId: input.email.threadExternalId,
          id: {
            not: input.email.emailMessageId
          }
        },
        select: {
          id: true,
          subject: true,
          snippet: true,
          fromAddress: true,
          receivedAt: true
        },
        orderBy: {
          receivedAt: "desc"
        },
        take: 5
      }),
    prisma.processingRun
      .findMany({
        where: {
          workspaceId: input.workspaceId,
          emailMessage: {
            threadExternalId: input.email.threadExternalId
          }
        },
        select: {
          id: true,
          summary: true,
          status: true,
          createdAt: true
        },
        orderBy: {
          createdAt: "desc"
        },
        take: 4
      })
  ]);

  const threadAnalysis = summarizeThreadAnalysis({
    email: input.email,
    threadMessages,
    priorRuns
  });

  const knowledge = await searchKnowledgeBase({
    workspaceId: input.workspaceId,
    query: buildKnowledgeQuery(input),
    limit: 8
  });

  const legacyFacts = buildLegacyFacts(input.facts, input.understanding);
  const evaluationEmail = {
    envelope: {
      id: input.email.emailMessageId,
      emailProfileId: input.email.emailProfileId,
      threadExternalId: input.email.threadExternalId,
      subject: input.email.subject,
      from: {
        email: input.email.fromAddress
      },
      to: input.email.toAddresses.map((email) => ({ email })),
      cc: input.email.ccAddresses.map((email) => ({ email })),
      snippet: input.email.bodyText.slice(0, 180),
      receivedAt: input.email.receivedAt,
      labels: input.email.labels
    },
    bodyText: input.email.bodyText,
    bodyHtml: input.email.bodyHtml,
    attachments: input.email.attachments.map((attachment) => ({
      id: attachment.id,
      filename: attachment.filename,
      mimeType: attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
      documentId: attachment.documentId,
      extractedText: attachment.extractedText
    })),
    metadata: {
      ...input.email.metadata,
      threadSummary: threadAnalysis.summary,
      threadFlags: {
        followUpDetected: threadAnalysis.followUpDetected,
        repeatedIssueDetected: threadAnalysis.repeatedIssueDetected,
        alreadyHandled: threadAnalysis.alreadyHandled
      }
    }
  };

  const ruleEvaluations = rules
    .filter((rule) => Boolean(rule.parsedRule?.parsedRule))
    .map((rule) => ({
      rule,
      evaluation: evaluateRuleMatch({
        rule: rule.parsedRule?.parsedRule as StructuredRule,
        ruleId: rule.id,
        email: {
          ...evaluationEmail,
          bodyText:
            (rule.parsedRule?.parsedRule as StructuredRule | null)?.sourcesToInspect.includes("thread.history")
              ? `${input.email.bodyText}\n\nThread context:\n${threadAnalysis.summary}\n${threadMessages
                  .map((item) => `${item.fromAddress}: ${item.snippet ?? item.subject ?? ""}`)
                  .join("\n")}`
              : input.email.bodyText
        },
        facts: legacyFacts
      })
    }))
    .filter((item) => item.evaluation.ruleMatched);

  const matchedRules: MatchedRuleRecord[] = ruleEvaluations
    .map(({ rule, evaluation }) => ({
      ruleId: rule.id,
      ruleName: rule.name,
      mode: getEffectiveRuleMode({
        mode: rule.mode,
        status: rule.status,
        parsedRule: (rule.parsedRule?.parsedRule as StructuredRule | null) ?? null
      }),
      priority: rule.priority,
      riskLevel: rule.riskLevel,
      approvalRequired: rule.approvalRequired,
      whyMatched: evaluation.reasons[0] ?? `Matched against ${rule.name} using available evidence.`,
      warnings: ((rule.parsedRule?.warnings as string[] | null) ?? []).concat(
        (rule.ambiguityWarnings as string[] | null) ?? []
      ),
      actions:
        (rule.parsedRule?.parsedRule as StructuredRule | null)?.actions.map((action) => action.type) ??
        [],
      outcome: evaluation.outcome,
      shouldAct: evaluation.shouldAct,
      shouldExtract: evaluation.shouldExtract,
      missingEvidence: evaluation.missingEvidence,
      ambiguityWarnings: evaluation.ambiguityWarnings
    }))
    .sort((left, right) => left.priority - right.priority);

  const retrievedItems: RetrievedContextRecord[] = [
    {
      sourceType: "thread_context" as const,
      sourceId: input.email.threadExternalId,
      sourceName: "Thread summary",
      snippet: threadAnalysis.summary,
      confidence: 0.84,
      metadata: {
        messageCount: threadAnalysis.messageCount,
        priorMessageCount: threadAnalysis.priorMessageCount,
        followUpDetected: threadAnalysis.followUpDetected,
        repeatedIssueDetected: threadAnalysis.repeatedIssueDetected,
        alreadyHandled: threadAnalysis.alreadyHandled
      }
    },
    ...knowledge.items.map((item) => ({
      sourceType: "knowledge_base" as const,
      sourceId: item.documentId,
      sourceName: item.title,
      snippet: item.excerpt,
      confidence: item.score,
      location: {
        page: item.citation.page,
        sheet: item.citation.sheetName,
        row: item.citation.rowStart
      }
    })),
    ...threadMessages.map((item) => ({
      sourceType: "thread_context" as const,
      sourceId: item.id,
      sourceName: item.subject ?? "Prior thread message",
      snippet: item.snippet ?? item.subject ?? "",
      confidence: 0.72,
      metadata: {
        fromAddress: item.fromAddress,
        receivedAt: item.receivedAt.toISOString()
      }
    })),
    ...priorRuns.map((item) => ({
      sourceType: "processing_run" as const,
      sourceId: item.id,
      sourceName: "Related prior processing run",
      snippet: item.summary ?? item.status,
      confidence: 0.66,
      metadata: {
        status: item.status,
        createdAt: item.createdAt.toISOString()
      }
    }))
  ];

  return {
    candidateRules: rules.map((rule) => ({
      id: rule.id,
      name: rule.name,
      priority: rule.priority,
      riskLevel: rule.riskLevel,
      approvalRequired: rule.approvalRequired,
      warnings: ((rule.parsedRule?.warnings as string[] | null) ?? []).concat(
        (rule.ambiguityWarnings as string[] | null) ?? []
      ),
      parsedRule: rule.parsedRule as { parsedRule: StructuredRule | null } | null
    })),
    matchedRules,
    ruleEvaluations: ruleEvaluations
      .map(({ rule, evaluation }) => ({
        ruleId: rule.id,
        ruleName: rule.name,
        ruleMatched: evaluation.ruleMatched,
        shouldAct: evaluation.shouldAct,
        shouldExtract: evaluation.shouldExtract,
        evidenceSufficient: evaluation.evidenceSufficient,
        outcome: evaluation.outcome,
        reasons: evaluation.reasons,
        missingEvidence: evaluation.missingEvidence,
        ambiguityWarnings: evaluation.ambiguityWarnings,
        evaluationConfidence: evaluation.evaluationConfidence,
        matchedConditions: evaluation.matchedConditions.map((condition) => ({
          conditionId: condition.conditionId,
          field: condition.field,
          matched: condition.matched,
          reason: condition.reason,
          actualValues: condition.actualValues,
          evidenceCount: condition.evidence.length
        })),
        failedConditions: evaluation.failedConditions.map((condition) => ({
          conditionId: condition.conditionId,
          field: condition.field,
          matched: condition.matched,
          reason: condition.reason,
          actualValues: condition.actualValues,
          evidenceCount: condition.evidence.length
        })),
        noActionConditions: evaluation.noActionConditions.map((condition) => ({
          id: condition.id,
          description: condition.description,
          triggered: condition.triggered,
          reasonCode: condition.reasonCode,
          evidenceCount: condition.evidence.length
        })),
        actionEligibility: evaluation.actionEligibility,
        extractionEligibility: evaluation.extractionEligibility
      }))
      .sort((left, right) => {
        const leftPriority = rules.find((rule) => rule.id === left.ruleId)?.priority ?? 1000;
        const rightPriority = rules.find((rule) => rule.id === right.ruleId)?.priority ?? 1000;
        return leftPriority - rightPriority;
      }),
    threadAnalysis,
    retrievedItems,
    knowledgeItems: knowledge.items
  };
}
