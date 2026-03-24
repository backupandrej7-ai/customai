import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { answerQuestionFromKnowledge, planProcessingActions } from "@/lib/processing/action-planning-service";
import { completeProcessingRunRecord, createProcessingRunRecord, serializeRunSummary } from "@/lib/processing/processing-repository";
import { draftReply } from "@/lib/processing/reply-drafting-service";
import { StructuredRule } from "@/lib/rules/schema";
import { asRecord } from "@/lib/utils/json";
import { EmailContentRecord } from "@/types/domain";
import { OrchestrationActionRecord, OrchestrationRunResult, OrchestrationStageRecord } from "@/types/orchestration";
import { buildApprovalDecisions } from "@/lib/orchestration/approval-engine";
import { writeOrchestrationAuditTrail } from "@/lib/orchestration/audit-engine";
import { understandAttachments } from "@/lib/orchestration/attachment-understanding-service";
import { normalizeEmailForProcessing } from "@/lib/orchestration/email-ingestion-service";
import { understandNormalizedEmail } from "@/lib/orchestration/email-understanding-stage";
import { executeOrchestrationActions } from "@/lib/orchestration/execution-engine";
import { buildDocumentExtractionPlans } from "@/lib/extractions/document-extraction-service";
import { syncExtractedRowsForRule } from "@/lib/extractions/repository";
import { extractFactsForOrchestration } from "@/lib/orchestration/fact-extraction-service";
import { retrieveOrchestrationContext } from "@/lib/orchestration/retrieval-service";
import {
  resolveExecutionModeSuggestion,
  scoreActionRisk,
  summarizeRunRisk
} from "@/lib/orchestration/risk-engine";
import { evaluateRuleMatch } from "@/lib/rules/rule-matcher";

interface RunInput {
  workspaceId: string;
  emailProfileId: string;
  emailMessageId: string;
  mode: "SIMULATION" | "LIVE" | "SANDBOX";
  email: EmailContentRecord;
  triggeredBy?: "SYSTEM" | "USER" | "SCHEDULE";
  ruleOverride?: StructuredRule;
  dryRun?: boolean;
}

function nowIso() {
  return new Date().toISOString();
}

async function workspaceContexts(workspaceId: string, emailProfileId: string) {
  const [workspace, profile] = await Promise.all([
    prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: {
        id: true,
        name: true,
        slug: true,
        settings: true,
        plan: true
      }
    }),
    prisma.emailProfile.findUnique({
      where: { id: emailProfileId },
      select: {
        id: true,
        emailAddress: true,
        provider: true,
        settings: true
      }
    })
  ]);

  if (!workspace) {
    throw new AppError("Workspace not found for orchestration run.", 404);
  }

  if (!profile) {
    throw new AppError("Email profile not found for orchestration run.", 404);
  }

  return {
    workspaceContext: {
      workspaceName: workspace.name,
      workspaceSlug: workspace.slug,
      workspacePlan: workspace.plan,
      aiPolicy: asRecord((workspace.settings as Record<string, unknown> | null) ?? {}).aiPolicy ?? {
        autoExecute: false,
        allowAutoSend: false,
        forceApprovalForAllActions: false
      }
    },
    profileContext: {
      emailAddress: profile.emailAddress,
      provider: profile.provider,
      settings: (profile.settings as Record<string, unknown> | null) ?? {}
    }
  };
}

async function withStage<T>(
  stageTrace: OrchestrationStageRecord[],
  stage: OrchestrationStageRecord["stage"],
  fn: () => Promise<{ summary: string; data?: Record<string, unknown>; value: T }>
) {
  const startedAt = nowIso();
  try {
    const result = await fn();
    stageTrace.push({
      stage,
      status: "COMPLETED",
      summary: result.summary,
      startedAt,
      completedAt: nowIso(),
      data: result.data
    });
    return result.value;
  } catch (error) {
    stageTrace.push({
      stage,
      status: "FAILED",
      summary: error instanceof Error ? error.message : `${stage} failed.`,
      startedAt,
      completedAt: nowIso()
    });
    throw error;
  }
}

function convertPlannedActions(input: {
  plannedActions: Awaited<ReturnType<typeof planProcessingActions>>["actions"];
  knowledgeAnswer?: OrchestrationRunResult["knowledgeAnswer"];
  draftPayload?: Awaited<ReturnType<typeof draftReply>>;
  matchedRules: OrchestrationRunResult["matchedRules"];
  facts: OrchestrationRunResult["facts"];
  workspacePolicy?: Record<string, unknown>;
}): OrchestrationActionRecord[] {
  return input.plannedActions.map((action) => {
    const risk = scoreActionRisk({
      action: {
        type: action.type,
        confidence: action.confidence,
        evidenceCount: action.citations.length
      },
      matchedRules: input.matchedRules,
      facts: input.facts,
      workspacePolicy: input.workspacePolicy
    });

    return {
      type: action.type,
      title: action.title,
      params: {
        ...action.payload,
        ...(action.type === "CREATE_DRAFT" ||
        action.type === "REPLY" ||
        action.type === "REPLY_ALL" ||
        action.type === "FORWARD" ||
        action.type === "ANSWER_WITH_KNOWLEDGE"
          ? {
              draft: input.draftPayload,
              answer: input.knowledgeAnswer
            }
          : {})
      },
      reason: `Planned from matched rules with ${action.citations.length} supporting evidence references.`,
      evidence: action.citations.map((citation) => ({
        sourceType:
          citation.sourceType === "attachment"
            ? "email_attachment"
            : citation.sourceType === "knowledge_base"
              ? "knowledge_base"
              : citation.sourceType === "metadata"
                ? "email_metadata"
                : "email_body",
        sourceId: citation.sourceId,
        sourceName: citation.sourceId,
        snippet: citation.excerpt,
        confidence: action.confidence,
        location: citation.locator
          ? {
              page: citation.locator.page,
              sheet: citation.locator.sheet,
              row: citation.locator.row
            }
          : undefined
      })),
      confidence: action.confidence,
      risk,
      executionModeSuggestion: resolveExecutionModeSuggestion({
        actionType: action.type,
        matchedRules: input.matchedRules,
        workspacePolicy: input.workspacePolicy,
        risk
      })
    };
  });
}

function dedupeOrchestrationActions(actions: OrchestrationActionRecord[]) {
  const actionMap = new Map<string, OrchestrationActionRecord>();

  for (const action of actions) {
    const key = JSON.stringify({
      type: action.type,
      params: action.params,
      executionModeSuggestion: action.executionModeSuggestion
    });
    const existing = actionMap.get(key);

    if (!existing) {
      actionMap.set(key, action);
      continue;
    }

    const mergedEvidence = [...existing.evidence];
    const seenEvidence = new Set(
      existing.evidence.map((item) =>
        JSON.stringify({
          sourceType: item.sourceType,
          sourceId: item.sourceId,
          snippet: item.snippet,
          location: item.location
        })
      )
    );

    for (const evidence of action.evidence) {
      const evidenceKey = JSON.stringify({
        sourceType: evidence.sourceType,
        sourceId: evidence.sourceId,
        snippet: evidence.snippet,
        location: evidence.location
      });

      if (seenEvidence.has(evidenceKey)) {
        continue;
      }

      seenEvidence.add(evidenceKey);
      mergedEvidence.push(evidence);
    }

    actionMap.set(key, {
      ...existing,
      confidence: Math.max(existing.confidence, action.confidence),
      evidence: mergedEvidence,
      risk: action.risk.score > existing.risk.score ? action.risk : existing.risk
    });
  }

  return Array.from(actionMap.values());
}

export async function runOrchestrationPipeline(input: RunInput) {
  const { workspaceContext, profileContext } = await workspaceContexts(input.workspaceId, input.emailProfileId);
  const normalizedEmail = normalizeEmailForProcessing({
    workspaceId: input.workspaceId,
    emailProfileId: input.emailProfileId,
    emailMessageId: input.emailMessageId,
    email: input.email,
    workspaceContext,
    profileContext
  });

  const run = await createProcessingRunRecord({
    workspaceId: input.workspaceId,
    emailProfileId: input.emailProfileId,
    emailMessageId: input.emailMessageId,
    mode: input.mode,
    triggeredBy: input.triggeredBy ?? "USER",
    processingKey: normalizedEmail.processingKey,
    inputSnapshot: normalizedEmail.snapshot
  });

  if (run.status === "COMPLETED" && (run.structuredResult as Record<string, unknown> | null)) {
    const structured = run.structuredResult as Record<string, unknown>;
    const orchestration = (structured as unknown as OrchestrationRunResult) ?? undefined;

    return serializeRunSummary({
      runId: run.id,
      emailMessageId: input.emailMessageId,
      workspaceId: input.workspaceId,
      mode: input.mode,
      status: "COMPLETED",
      createdAt: run.createdAt.toISOString(),
      emailIntent: undefined,
      extractedFacts: undefined,
      decision: {
        matchedRuleIds:
          Array.isArray(structured.matchedRules)
            ? (structured.matchedRules as Array<Record<string, unknown>>).map((rule) => String(rule.ruleId))
            : [],
        rationaleSummary: String((structured.understanding as Record<string, unknown> | undefined)?.summary ?? run.summary ?? "Previously completed processing run."),
        actions: [],
        escalationNeeded: false
      },
      orchestration
    });
  }

  const stageTrace: OrchestrationStageRecord[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];

  try {
    await withStage(stageTrace, "ingestion", async () => ({
      summary: `Normalized email ${normalizedEmail.subject} with ${normalizedEmail.attachments.length} attachments.`,
      data: {
        attachmentCount: normalizedEmail.attachments.length,
        threadContextCount: normalizedEmail.threadContext.length
      },
      value: true
    }));

    const understanding = await withStage(stageTrace, "email_understanding", async () => {
      const value = await understandNormalizedEmail(input.workspaceId, normalizedEmail);
      return {
        summary: value.summary,
        data: {
          primaryIntent: value.primaryIntent,
          urgency: value.urgency,
          sentiment: value.sentiment
        },
        value
      };
    });

    const attachments = await withStage(stageTrace, "attachment_understanding", async () => {
      const value = await understandAttachments(input.workspaceId, normalizedEmail.attachments);
      return {
        summary:
          value.length > 0
            ? `Reviewed ${value.length} attachments for document type and key facts.`
            : "No attachments required additional understanding.",
        data: {
          attachmentTypes: value.map((attachment) => attachment.documentType)
        },
        value
      };
    });

    const factExtraction = await withStage(stageTrace, "fact_extraction", async () => {
      const value = await extractFactsForOrchestration({
        email: normalizedEmail,
        understanding,
        attachments
      });
      return {
        summary: `Extracted ${value.facts.length} structured facts from the email and attachments.`,
        data: {
          factKeys: value.facts.map((fact) => fact.key)
        },
        value
      };
    });

    const retrieval = await withStage(stageTrace, "rule_matching", async () => {
      const value = await retrieveOrchestrationContext({
        workspaceId: input.workspaceId,
        email: normalizedEmail,
        understanding,
        facts: factExtraction.facts
      });

      const matchedRules =
        input.ruleOverride != null
          ? (() => {
              const evaluation = evaluateRuleMatch({
                rule: input.ruleOverride,
                ruleId: "override-rule",
                email: {
                  envelope: {
                    id: normalizedEmail.emailMessageId,
                    emailProfileId: normalizedEmail.emailProfileId,
                    threadExternalId: normalizedEmail.threadExternalId,
                    subject: normalizedEmail.subject,
                    from: {
                      email: normalizedEmail.fromAddress
                    },
                    to: normalizedEmail.toAddresses.map((email) => ({ email })),
                    cc: normalizedEmail.ccAddresses.map((email) => ({ email })),
                    snippet: normalizedEmail.bodyText.slice(0, 180),
                    receivedAt: normalizedEmail.receivedAt,
                    labels: normalizedEmail.labels
                  },
                  bodyText: normalizedEmail.bodyText,
                  bodyHtml: normalizedEmail.bodyHtml,
                  attachments: normalizedEmail.attachments.map((attachment) => ({
                    id: attachment.id,
                    filename: attachment.filename,
                    mimeType: attachment.mimeType,
                    sizeBytes: attachment.sizeBytes,
                    documentId: attachment.documentId,
                    extractedText: attachment.extractedText
                  })),
                  metadata: {
                    ...normalizedEmail.metadata,
                    threadSummary: value.threadAnalysis.summary,
                    threadFlags: {
                      followUpDetected: value.threadAnalysis.followUpDetected,
                      repeatedIssueDetected: value.threadAnalysis.repeatedIssueDetected,
                      alreadyHandled: value.threadAnalysis.alreadyHandled
                    }
                  }
                },
                facts: factExtraction.legacyFacts
              });

              return [
                {
                  ruleId: "override-rule",
                  ruleName: input.ruleOverride.name,
                  mode: "SUGGEST_ONLY" as const,
                  priority: input.ruleOverride.priority,
                  riskLevel: input.ruleOverride.riskLevel,
                  approvalRequired: input.ruleOverride.approvalRequired,
                  whyMatched: evaluation.reasons[0] ?? "Matched in simulation against the provided override rule.",
                  warnings: input.ruleOverride.conflictHints,
                  actions: input.ruleOverride.actions.map((action) => action.type),
                  outcome: evaluation.outcome,
                  shouldAct: evaluation.shouldAct,
                  shouldExtract: evaluation.shouldExtract,
                  missingEvidence: evaluation.missingEvidence,
                  ambiguityWarnings: evaluation.ambiguityWarnings
                }
              ];
            })()
          : value.matchedRules;

      return {
        summary:
          matchedRules.length > 0
            ? `Matched ${matchedRules.length} candidate rules for this email.`
            : "No active rule met the required conditions.",
        data: {
          matchedRuleIds: matchedRules.map((rule) => rule.ruleId)
        },
        value: {
          ...value,
          matchedRules
        }
      };
    });

    const retrievedItems = await withStage(stageTrace, "retrieval", async () => ({
      summary:
        retrieval.retrievedItems.length > 0
          ? `Retrieved ${retrieval.retrievedItems.length} supporting context items.`
          : "No additional knowledge retrieval was required.",
      data: {
        retrievalCount: retrieval.retrievedItems.length
      },
      value: retrieval.retrievedItems
    }));

    const matchedStructuredRules = input.ruleOverride
      ? [
          {
            ruleId: "override-rule",
            ruleName: input.ruleOverride.name,
            rule: input.ruleOverride
          }
        ]
      : retrieval.candidateRules
          .filter((rule) =>
            retrieval.ruleEvaluations.some(
              (evaluation) =>
                evaluation.ruleId === rule.id &&
                evaluation.ruleMatched &&
                (evaluation.shouldAct || evaluation.shouldExtract)
            )
          )
          .flatMap((rule) =>
            rule.parsedRule?.parsedRule
              ? [
                  {
                    ruleId: rule.id,
                    ruleName: rule.name,
                    rule: rule.parsedRule.parsedRule as StructuredRule
                  }
                ]
              : []
          );

    const effectiveRuleEvaluations = input.ruleOverride
      ? [
          (() => {
            const evaluation = evaluateRuleMatch({
              rule: input.ruleOverride,
              ruleId: "override-rule",
              email: {
                envelope: {
                  id: normalizedEmail.emailMessageId,
                  emailProfileId: normalizedEmail.emailProfileId,
                  threadExternalId: normalizedEmail.threadExternalId,
                  subject: normalizedEmail.subject,
                  from: { email: normalizedEmail.fromAddress },
                  to: normalizedEmail.toAddresses.map((email) => ({ email })),
                  cc: normalizedEmail.ccAddresses.map((email) => ({ email })),
                  snippet: normalizedEmail.bodyText.slice(0, 180),
                  receivedAt: normalizedEmail.receivedAt,
                  labels: normalizedEmail.labels
                },
                bodyText: normalizedEmail.bodyText,
                bodyHtml: normalizedEmail.bodyHtml,
                attachments: normalizedEmail.attachments.map((attachment) => ({
                  id: attachment.id,
                  filename: attachment.filename,
                  mimeType: attachment.mimeType,
                  sizeBytes: attachment.sizeBytes,
                  documentId: attachment.documentId,
                  extractedText: attachment.extractedText
                })),
                metadata: {
                  ...normalizedEmail.metadata,
                  threadSummary: retrieval.threadAnalysis.summary,
                  threadFlags: {
                    followUpDetected: retrieval.threadAnalysis.followUpDetected,
                    repeatedIssueDetected: retrieval.threadAnalysis.repeatedIssueDetected,
                    alreadyHandled: retrieval.threadAnalysis.alreadyHandled
                  }
                }
              },
              facts: factExtraction.legacyFacts
            });

            return {
              ruleId: "override-rule",
              ruleName: input.ruleOverride.name,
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
            };
          })()
        ]
      : retrieval.ruleEvaluations;

    const documentExtraction = await withStage(stageTrace, "document_extraction", async () => {
      const plans = await buildDocumentExtractionPlans({
        workspaceId: input.workspaceId,
        email: normalizedEmail,
        matchedRules: matchedStructuredRules
      });

      if (!input.ruleOverride && plans.length > 0) {
        for (const plan of plans) {
          await syncExtractedRowsForRule({
            workspaceId: input.workspaceId,
            ruleId: plan.ruleId,
            processingRunId: run.id,
            emailProfileId: input.emailProfileId,
            emailMessageId: input.emailMessageId,
            datasetKey: plan.datasetKey,
            title: plan.title,
            mode: plan.mode,
            columns: plan.columns,
            rows: plan.rows
          });
        }
      }

      const summaries = plans.map((plan) => ({
        ruleId: plan.ruleId,
        datasetKey: plan.datasetKey,
        rowCount: plan.rows.length,
        skippedReasons: plan.skippedReasons,
        missingFieldKeys: plan.missingFieldKeys,
        noExtractionReason: plan.noExtractionReason
      }));
      const extractedRowCount = summaries.reduce((count, item) => count + item.rowCount, 0);

      return {
        summary:
          plans.length === 0
            ? "No matched rule required document extraction."
            : extractedRowCount > 0
              ? `Extracted ${extractedRowCount} structured document rows.`
              : "Document extraction rules matched, but no requested fields were found.",
        data: {
          datasetKeys: summaries.map((item) => item.datasetKey),
          rowCount: extractedRowCount
        },
        value: summaries
      };
    });

    const needsKnowledge =
      understanding.primaryIntent === "shipping_policy_question" ||
      retrieval.ruleEvaluations.some(
        (evaluation) =>
          evaluation.outcome === "ACTION" &&
          evaluation.actionEligibility.some(
            (action) => action.actionType === "ANSWER_WITH_KNOWLEDGE" && action.eligible
          )
      );

    const knowledgeAnswer = needsKnowledge
      ? await answerQuestionFromKnowledge({
          workspaceId: input.workspaceId,
          question: `${understanding.requestedAction}. ${normalizedEmail.bodyText}`,
          retrievedContext: retrieval.knowledgeItems.map((item) => `${item.title}\n${item.excerpt}`).join("\n\n")
        }).then((answer) => ({
          answer: answer.answer,
          confidence: answer.confidence,
          citations: retrieval.knowledgeItems.map((item) => ({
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
          }))
        }))
      : undefined;

    const planning = await withStage(stageTrace, "planning", async () => {
      const planned = await planProcessingActions({
        workspaceId: input.workspaceId,
        emailSummary: understanding.summary,
        matchedRules: matchedStructuredRules.map((item) => ({
          ruleId: item.ruleId,
          rule: item.rule
        })),
        extractedFacts: {
          understanding,
          facts: factExtraction.facts
        },
        knowledgeItems: retrieval.knowledgeItems
      });

      const requiresDraft = planned.actions.some(
        (action) =>
          action.type === "CREATE_DRAFT" ||
          action.type === "REPLY" ||
          action.type === "REPLY_ALL" ||
          action.type === "FORWARD" ||
          action.type === "ANSWER_WITH_KNOWLEDGE"
      );

      const draftPayload = requiresDraft
        ? await draftReply({
            workspaceId: input.workspaceId,
            email: input.email,
            threadSummary: retrieval.threadAnalysis.summary,
            knowledgeItems: retrieval.knowledgeItems.map((item) => ({
              title: item.title,
              excerpt: item.excerpt
            }))
          })
        : undefined;

      const actions = dedupeOrchestrationActions(
        convertPlannedActions({
          plannedActions: planned.actions,
          knowledgeAnswer,
          draftPayload,
          matchedRules: retrieval.matchedRules,
          facts: factExtraction.facts,
          workspacePolicy: asRecord(workspaceContext.aiPolicy)
        })
      );

      return {
        summary:
          actions.length > 0
            ? `Planned ${actions.length} safe actions for review or execution.`
            : "No actions were planned because no rule or policy path qualified.",
        data: {
          actionTypes: actions.map((action) => action.type)
        },
        value: {
          actions
        }
      };
    });

    const riskSummary = await withStage(stageTrace, "risk", async () => {
      const value = summarizeRunRisk(planning.actions);
      return {
        summary: `Overall run risk assessed as ${value.level}.`,
        data: value as unknown as Record<string, unknown>,
        value
      };
    });

    const approvals = await withStage(stageTrace, "approval", async () => {
      const value = buildApprovalDecisions({
        actions: planning.actions,
        workspacePolicy: asRecord(workspaceContext.aiPolicy)
      });
      return {
        summary:
          value.some((item) => item.required)
            ? `${value.filter((item) => item.required).length} actions require approval.`
            : "No approval gates were required for this run.",
        data: {
          requiredCount: value.filter((item) => item.required).length
        },
        value
      };
    });

    const execution = await withStage(stageTrace, "execution", async () => {
      const executableActions = planning.actions.map((action) => ({
        ...action,
        executionModeSuggestion:
          approvals.find((approval) => approval.actionType === action.type)?.required === true
            ? ("REQUIRE_APPROVAL" as const)
            : action.executionModeSuggestion
      }));

      const value = await executeOrchestrationActions({
        workspaceId: input.workspaceId,
        email: normalizedEmail,
        actions: executableActions,
        dryRun: input.dryRun ?? input.mode !== "LIVE"
      });

      return {
        summary: value.map((item) => `${item.actionType}:${item.status}`).join(", "),
        data: {
          executionStatuses: value
        },
        value
      };
    });

    const result: OrchestrationRunResult = {
      normalizedEmail,
      threadAnalysis: retrieval.threadAnalysis,
      understanding,
      attachments,
      facts: factExtraction.facts,
      matchedRules: retrieval.matchedRules,
      ruleEvaluations: effectiveRuleEvaluations,
      retrieval: retrievedItems,
      documentExtraction,
      knowledgeAnswer,
      actions: planning.actions.map((action) => ({
        ...action,
        executionModeSuggestion:
          approvals.find((approval) => approval.actionType === action.type)?.required === true
            ? "REQUIRE_APPROVAL"
            : action.executionModeSuggestion
      })),
      approvals,
      execution,
      riskSummary,
      stageTrace,
      warnings,
      errors,
      modelMetadata: {
        usedOpenRouter: Boolean(process.env.OPENROUTER_API_KEY)
      }
    };

    const failedExecutions = execution.filter((item) => item.status === "FAILED");
    const runStatus = failedExecutions.length > 0 ? "FAILED" : "COMPLETED";
    if (failedExecutions.length > 0) {
      errors.push(...failedExecutions.map((item) => `${item.actionType}: ${item.detail}`));
      result.errors = [...errors];
    }

    await completeProcessingRunRecord({
      runId: run.id,
      status: runStatus,
      emailIntent: understanding.primaryIntent,
      summary:
        failedExecutions.length > 0
          ? `Execution failed for ${failedExecutions.length} action(s).`
          : understanding.summary,
      structuredResult: result as unknown as Record<string, unknown>,
      actions: result.actions,
      executionResults: execution
    });

    await writeOrchestrationAuditTrail({
      workspaceId: input.workspaceId,
      runId: run.id,
      mode: input.mode,
      result
    });

    return serializeRunSummary({
      runId: run.id,
      emailMessageId: input.emailMessageId,
      workspaceId: input.workspaceId,
      mode: input.mode,
      status: runStatus,
      createdAt: run.createdAt.toISOString(),
      emailIntent: factExtraction.legacyIntent,
      extractedFacts: factExtraction.legacyFacts,
      decision: {
        matchedRuleIds: result.matchedRules.map((rule) => rule.ruleId),
        rationaleSummary: understanding.summary,
        actions: result.actions.map((action) => ({
          type: action.type as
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
            | "REQUEST_APPROVAL",
          riskLevel: action.risk.level,
          requiresApproval: approvals.find((approval) => approval.actionType === action.type)?.required ?? false,
          confidence: action.confidence,
          title: action.title,
          payload: action.params,
          citations: action.evidence.map((evidence) => ({
            sourceType:
              evidence.sourceType === "email_attachment"
                ? "attachment"
                : evidence.sourceType === "knowledge_base"
                  ? "knowledge_base"
                  : evidence.sourceType === "email_metadata"
                    ? "metadata"
                    : "email_body",
            sourceId: evidence.sourceId,
            excerpt: evidence.snippet,
            locator: evidence.location
              ? {
                  page: evidence.location.page,
                  sheet: evidence.location.sheet,
                  row: evidence.location.row
                }
              : undefined
          }))
        })),
        escalationNeeded: result.actions.some((action) => action.type === "ESCALATE")
      },
      orchestration: result
    });
  } catch (error) {
    errors.push(error instanceof Error ? error.message : "Unknown orchestration failure.");

    await completeProcessingRunRecord({
      runId: run.id,
      status: "FAILED",
      summary: errors[0],
      structuredResult: {
        normalizedEmail,
        stageTrace,
        warnings,
        errors
      },
      actions: []
    });

    throw error;
  }
}
