import { writeAuditEvent } from "@/lib/audit/audit-logger";
import { OrchestrationRunResult } from "@/types/orchestration";

export async function writeOrchestrationAuditTrail(input: {
  workspaceId: string;
  runId: string;
  mode: "SIMULATION" | "LIVE" | "SANDBOX";
  result: OrchestrationRunResult;
}) {
  const events = [
    {
      eventType: input.mode === "SIMULATION" ? "processing.simulated" : "processing.completed",
      message: input.result.understanding.summary,
      payload: {
        primaryIntent: input.result.understanding.primaryIntent,
        matchedRules: input.result.matchedRules.map((rule) => rule.ruleName),
        actionCount: input.result.actions.length,
        riskLevel: input.result.riskSummary.level
      }
    },
    ...input.result.stageTrace.map((stage) => ({
      eventType: `processing.stage.${stage.stage}`,
      message: stage.summary,
      payload: {
        status: stage.status,
        startedAt: stage.startedAt,
        completedAt: stage.completedAt,
        data: stage.data
      }
    }))
  ];

  await Promise.all(
    events.map((event) =>
      writeAuditEvent({
        workspaceId: input.workspaceId,
        actorType: "AI",
        entityType: "ProcessingRun",
        entityId: input.runId,
        eventType: event.eventType,
        message: event.message,
        payload: event.payload
      })
    )
  );
}
