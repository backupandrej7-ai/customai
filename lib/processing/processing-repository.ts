import { prisma } from "@/lib/db";
import { toNullablePrismaJson, toPrismaJson } from "@/lib/db/json";
import { AppError } from "@/lib/errors";
import { asRecord } from "@/lib/utils/json";
import { ProcessingDecision, ProcessingRunRecord, ProposedActionRecord } from "@/types/domain";
import {
  ExecutionResultRecord,
  OrchestrationActionRecord,
  OrchestrationRunResult
} from "@/types/orchestration";

export async function createProcessingRunRecord(input: {
  workspaceId: string;
  emailProfileId: string;
  emailMessageId: string;
  mode: "SIMULATION" | "LIVE" | "SANDBOX";
  triggeredBy: "SYSTEM" | "USER" | "SCHEDULE";
  processingKey?: string;
  inputSnapshot?: Record<string, unknown>;
}) {
  if (input.processingKey) {
    const existing = await prisma.processingRun.findFirst({
      where: {
        workspaceId: input.workspaceId,
        emailMessageId: input.emailMessageId,
        processingKey: input.processingKey,
        status: {
          in: ["RUNNING"]
        }
      }
    });

    if (existing) {
      return existing;
    }
  }

  return prisma.processingRun.create({
    data: {
      workspaceId: input.workspaceId,
      emailProfileId: input.emailProfileId,
      emailMessageId: input.emailMessageId,
      mode: input.mode,
      triggeredBy: input.triggeredBy,
      status: "RUNNING",
      processingKey: input.processingKey,
      inputSnapshot: toNullablePrismaJson(input.inputSnapshot)
    }
  });
}

export async function completeProcessingRunRecord(input: {
  runId: string;
  status: "COMPLETED" | "FAILED";
  emailIntent?: string;
  summary?: string;
  structuredResult?: Record<string, unknown>;
  actions: Array<ProposedActionRecord | OrchestrationActionRecord>;
  executionResults?: ExecutionResultRecord[];
}) {
  return prisma.$transaction(async (tx) => {
    const structuredResult = input.structuredResult ? asRecord(input.structuredResult) : undefined;
    const run = await tx.processingRun.update({
      where: { id: input.runId },
      data: {
        status: input.status,
        emailIntent: input.emailIntent,
        summary: input.summary,
        structuredResult: toNullablePrismaJson(structuredResult),
        stageTrace:
          structuredResult && "stageTrace" in structuredResult
            ? toNullablePrismaJson(asRecord(structuredResult.stageTrace))
            : undefined,
        retrievalSnapshot:
          structuredResult && "retrieval" in structuredResult
            ? toNullablePrismaJson(asRecord(structuredResult.retrieval))
            : undefined,
        riskSummary:
          structuredResult && "riskSummary" in structuredResult
            ? toNullablePrismaJson(asRecord(structuredResult.riskSummary))
            : undefined,
        modelMetadata:
          structuredResult && "modelMetadata" in structuredResult
            ? toNullablePrismaJson(asRecord(structuredResult.modelMetadata))
            : undefined,
        completedAt: new Date()
      }
    });

    const existingEmail = await tx.emailMessage.findUnique({
      where: {
        id: run.emailMessageId
      },
      select: {
        metadata: true
      }
    });
    const emailMetadata = asRecord(existingEmail?.metadata);
    const matchedRules = Array.isArray(structuredResult?.matchedRules)
      ? structuredResult.matchedRules.map((item) => asRecord(item))
      : [];
    await tx.emailMessage.update({
      where: {
        id: run.emailMessageId
      },
      data: {
        metadata: {
          ...emailMetadata,
          lastProcessingRunId: run.id,
          lastProcessingStatus: input.status,
          matchedRuleIds: matchedRules
            .map((item) => (typeof item.ruleId === "string" ? item.ruleId : undefined))
            .filter((item): item is string => Boolean(item)),
          matchedRuleNames: matchedRules
            .map((item) => (typeof item.ruleName === "string" ? item.ruleName : undefined))
            .filter((item): item is string => Boolean(item))
        }
      }
    });

    const defaultRequester = (
      await tx.workspaceMembership.findFirst({
        where: {
          workspaceId: run.workspaceId
        },
        orderBy: {
          createdAt: "asc"
        }
      })
    )?.userId;

    await tx.approvalRequest.deleteMany({
      where: {
        processingRunId: run.id
      }
    });

    await tx.proposedAction.deleteMany({
      where: {
        processingRunId: run.id
      }
    });

    for (const [index, action] of input.actions.entries()) {
      const normalized = "params" in action
        ? {
            actionType: action.type,
            riskLevel: action.risk.level,
            requiresApproval: action.risk.requiresApproval,
            confidence: action.confidence,
            title: action.title,
            reason: action.reason,
            payload: action.params,
            evidence: action.evidence,
            executionMode: action.executionModeSuggestion
          }
        : {
            actionType: action.type,
            riskLevel: action.riskLevel,
            requiresApproval: action.requiresApproval,
            confidence: action.confidence,
            title: action.title,
            reason: action.title,
            payload: action.payload,
            evidence: action.citations,
            executionMode: action.requiresApproval ? "REQUIRE_APPROVAL" : "SIMULATE"
          };
      const executionResult = input.executionResults?.[index];
      const actionStatus =
        executionResult?.status === "EXECUTED"
          ? "EXECUTED"
          : executionResult?.status === "FAILED"
            ? "FAILED"
            : executionResult?.status === "SKIPPED"
              ? "SKIPPED"
              : normalized.requiresApproval
                ? "PROPOSED"
                : executionResult?.status === "SIMULATED"
                  ? "SKIPPED"
                  : "PROPOSED";

      const createdAction = await tx.proposedAction.create({
        data: {
          workspaceId: run.workspaceId,
          processingRunId: run.id,
          actionType: normalized.actionType as ProposedActionRecord["type"],
          status: actionStatus,
          riskLevel: normalized.riskLevel,
          requiresApproval: normalized.requiresApproval,
          confidence: normalized.confidence,
          title: normalized.title,
          reason: normalized.reason,
          targetRef: executionResult?.externalRef,
          executionMode: normalized.executionMode,
          payload: toPrismaJson(normalized.payload),
          evidence: toNullablePrismaJson(normalized.evidence),
          executedAt: actionStatus === "EXECUTED" ? new Date() : undefined
        }
      });

      if (normalized.requiresApproval) {
        if (!defaultRequester) {
          throw new AppError("Unable to create approval requests without a workspace member.", 500);
        }

        await tx.approvalRequest.create({
          data: {
            workspaceId: run.workspaceId,
            processingRunId: run.id,
            proposedActionId: createdAction.id,
            requestedById: defaultRequester,
            status: "PENDING",
            rationale: normalized.reason,
            summary: toPrismaJson({
              title: normalized.title,
              riskLevel: normalized.riskLevel,
              confidence: normalized.confidence,
              executionMode: normalized.executionMode
            })
          }
        });
      }
    }

    return run;
  });
}

export async function serializeRunSummary(input: {
  runId: string;
  emailMessageId: string;
  workspaceId: string;
  mode: "SIMULATION" | "LIVE" | "SANDBOX";
  decision: ProcessingDecision;
  createdAt: string;
  status: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
  emailIntent?: ProcessingRunRecord["emailIntent"];
  extractedFacts?: ProcessingRunRecord["extractedFacts"];
  orchestration?: OrchestrationRunResult;
}): Promise<ProcessingRunRecord> {
  return {
    id: input.runId,
    emailMessageId: input.emailMessageId,
    workspaceId: input.workspaceId,
    mode: input.mode,
    status: input.status,
    createdAt: input.createdAt,
    emailIntent: input.emailIntent,
    extractedFacts: input.extractedFacts,
    decision: input.decision,
    orchestration: input.orchestration
  };
}
