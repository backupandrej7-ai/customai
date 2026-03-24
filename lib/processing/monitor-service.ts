import { prisma } from "@/lib/db";
import {
  normalizeProcessingRunResult,
  summarizeExtractedData
} from "@/lib/processing/processing-run-view";

export async function listProcessingRuns(workspaceId: string, limit = 20) {
  const runs = await prisma.processingRun.findMany({
    where: { workspaceId },
    include: {
      proposedActions: true,
      emailProfile: true,
      emailMessage: true,
      approvalRequests: true
    },
    orderBy: { createdAt: "desc" },
    take: limit
  });

  return runs.map((run) => {
    const structuredResult = normalizeProcessingRunResult(run.structuredResult);

    return {
      id: run.id,
      status: run.status,
      summary: run.summary,
      createdAt: run.createdAt.toISOString(),
      profileEmail: run.emailProfile.emailAddress,
      matchedRuleId: structuredResult.matchedRules[0]?.ruleId,
      matchedRuleName: structuredResult.matchedRules[0]?.ruleName,
      extractedDataSummary: summarizeExtractedData(structuredResult, run.summary),
      actions: run.proposedActions.map((action) => ({
        id: action.id,
        type: action.actionType,
        status: action.status,
        title: action.title
      })),
      structuredResult,
      emailMessage: run.emailMessage
        ? {
            subject: run.emailMessage.subject,
            fromAddress: run.emailMessage.fromAddress
          }
        : null
    };
  });
}
