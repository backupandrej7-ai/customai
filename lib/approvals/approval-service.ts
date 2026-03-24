import { z } from "zod";
import { prisma } from "@/lib/db";
import { approvalExecutionSchema } from "@/lib/api/contracts";
import { writeAuditEvent } from "@/lib/audit/audit-logger";
import { executeOrchestrationActions } from "@/lib/orchestration/execution-engine";
import { NormalizedEmailRecord, OrchestrationActionRecord } from "@/types/orchestration";
import { AppError } from "@/lib/errors";
import { asRecord } from "@/lib/utils/json";

type ApprovalExecutionInput = z.infer<typeof approvalExecutionSchema>;

function buildNormalizedEmailForExecution(input: {
  approval: any;
}): NormalizedEmailRecord {
  const email = input.approval.processingRun.emailMessage;
  const profile = input.approval.processingRun.emailProfile;
  const structured = (input.approval.processingRun.structuredResult as Record<string, unknown> | null) ?? {};
  const normalized = (structured.normalizedEmail as Record<string, unknown> | undefined) ?? {};

  return {
    processingKey: String(normalized.processingKey ?? input.approval.processingRun.id),
    workspaceId: input.approval.workspaceId,
    emailProfileId: profile.id,
    emailMessageId: email.id,
    threadExternalId: email.threadExternalId,
    subject: email.subject ?? "(no subject)",
    fromAddress: email.fromAddress,
    toAddresses: ((email.toAddresses as string[] | null) ?? []),
    ccAddresses: ((email.ccAddresses as string[] | null) ?? []),
    labels: ((email.labels as string[] | null) ?? []),
    bodyText: email.bodyText ?? "",
    bodyHtml: email.bodyHtml ?? undefined,
    htmlDerivedText: undefined,
    receivedAt: email.receivedAt.toISOString(),
    workspaceContext: asRecord(normalized.workspaceContext),
    profileContext: asRecord(normalized.profileContext),
    metadata: (email.metadata as Record<string, unknown> | null) ?? {},
    attachments: ((normalized.attachments as Array<Record<string, unknown>> | undefined) ?? []).map((attachment) => ({
      id: String(attachment.id),
      filename: String(attachment.filename),
      mimeType: String(attachment.mimeType),
      sizeBytes: Number(attachment.sizeBytes ?? 0),
      documentId: attachment.documentId ? String(attachment.documentId) : undefined,
      extractedText: String(attachment.extractedText ?? ""),
      documentType: String(attachment.documentType ?? "generic_document"),
      metadata: asRecord(attachment.metadata)
    })),
    threadContext: ((normalized.threadContext as Array<Record<string, unknown>> | undefined) ?? []).map((item) => ({
      id: String(item.id),
      fromAddress: String(item.fromAddress),
      subject: item.subject ? String(item.subject) : undefined,
      snippet: item.snippet ? String(item.snippet) : undefined,
      receivedAt: String(item.receivedAt)
    })),
    snapshot: asRecord(normalized.snapshot)
  };
}

function buildExecutableAction(input: {
  proposedAction: {
    actionType: string;
    title: string | null;
    reason: string | null;
    payload: unknown;
    evidence: unknown;
    confidence: number | null;
    riskLevel: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  };
}): OrchestrationActionRecord {
  return {
    type: input.proposedAction.actionType,
    title: input.proposedAction.title ?? input.proposedAction.actionType,
    params: asRecord(input.proposedAction.payload),
    reason: input.proposedAction.reason ?? "Approved by a human reviewer.",
    evidence: Array.isArray(input.proposedAction.evidence)
      ? (input.proposedAction.evidence as OrchestrationActionRecord["evidence"])
      : [],
    confidence: input.proposedAction.confidence ?? 0.8,
    risk: {
      score:
        input.proposedAction.riskLevel === "CRITICAL"
          ? 95
          : input.proposedAction.riskLevel === "HIGH"
            ? 80
            : input.proposedAction.riskLevel === "MEDIUM"
              ? 50
              : 20,
      level: input.proposedAction.riskLevel,
      requiresApproval: true,
      reasons: [input.proposedAction.reason ?? "Human approval was required."],
      blockers: []
    },
    executionModeSuggestion: "AUTO_EXECUTE"
  };
}

export async function listApprovalRequests(workspaceId: string, limit = 20) {
  return prisma.approvalRequest.findMany({
    where: {
      workspaceId
    },
    include: {
      proposedAction: true,
      processingRun: {
        include: {
          emailMessage: true
        }
      }
    },
    orderBy: {
      createdAt: "desc"
    },
    take: limit
  });
}

export async function executeApprovalRequest(
  approvalRequestId: string,
  input: ApprovalExecutionInput,
  actorUserId: string
) {
  const status = input.action === "approve" ? "APPROVED" : "REJECTED";

  const approval = await prisma.approvalRequest.findUniqueOrThrow({
    where: { id: approvalRequestId },
    include: {
      proposedAction: true,
      processingRun: {
        include: {
          emailMessage: true,
          emailProfile: true
        }
      }
    }
  });

  if (approval.workspaceId !== input.workspaceId) {
    throw new AppError("Approval request does not belong to this workspace.", 403);
  }

  const updatedApproval = await prisma.approvalRequest.update({
    where: { id: approvalRequestId },
    data: {
      status,
      adminNote: input.note,
      decisionNote: input.note,
      decidedAt: new Date(),
      decidedById: actorUserId
    }
  });

  await prisma.proposedAction.update({
    where: { id: approval.proposedActionId },
    data: {
      status: input.action === "approve" ? "APPROVED" : "REJECTED"
    }
  });

  let executionResult: Awaited<ReturnType<typeof executeOrchestrationActions>> | undefined;
  if (input.action === "approve") {
    executionResult = await executeOrchestrationActions({
      workspaceId: input.workspaceId,
      email: buildNormalizedEmailForExecution({
        approval
      }),
      actions: [buildExecutableAction({ proposedAction: approval.proposedAction })],
      dryRun: approval.processingRun.mode !== "LIVE"
    });

    if (executionResult[0]?.status === "EXECUTED" || executionResult[0]?.status === "SIMULATED") {
      await prisma.proposedAction.update({
        where: { id: approval.proposedActionId },
        data: {
          status: executionResult[0].status === "EXECUTED" ? "EXECUTED" : "SKIPPED",
          executedAt: executionResult[0].status === "EXECUTED" ? new Date() : undefined
        }
      });
    }
  }

  await writeAuditEvent({
    workspaceId: input.workspaceId,
    actorType: "USER",
    actorId: actorUserId,
    entityType: "ApprovalRequest",
    entityId: approvalRequestId,
    eventType: `approval.${input.action}`,
    message: `Approval request ${input.action}d by user.`,
    payload: {
      note: input.note,
      executionResult
    }
  });

  return {
    ...updatedApproval,
    executionResult
  };
}
