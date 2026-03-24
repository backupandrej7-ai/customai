import { EmailContentRecord } from "@/types/domain";
import { StructuredRule } from "@/lib/rules/schema";
import { runOrchestrationPipeline } from "@/lib/orchestration/orchestration-service";

export interface OrchestratorInput {
  workspaceId: string;
  emailProfileId: string;
  emailMessageId: string;
  mode: "SIMULATION" | "LIVE" | "SANDBOX";
  email: EmailContentRecord;
  triggeredBy?: "SYSTEM" | "USER" | "SCHEDULE";
  ruleOverride?: StructuredRule;
  dryRun?: boolean;
}

export async function runMailOrchestrator(input: OrchestratorInput) {
  return runOrchestrationPipeline({
    workspaceId: input.workspaceId,
    emailProfileId: input.emailProfileId,
    emailMessageId: input.emailMessageId,
    mode: input.mode,
    email: input.email,
    ruleOverride: input.ruleOverride,
    dryRun: input.dryRun,
    triggeredBy: input.triggeredBy ?? "USER"
  });
}
