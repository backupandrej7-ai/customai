import { ApprovalDecisionRecord, OrchestrationActionRecord } from "@/types/orchestration";

export function buildApprovalDecisions(input: {
  actions: OrchestrationActionRecord[];
  workspacePolicy?: Record<string, unknown>;
}): ApprovalDecisionRecord[] {
  return input.actions.map((action) => {
    const policyRequiresApproval = input.workspacePolicy?.forceApprovalForAllActions === true;
    const required = policyRequiresApproval || action.risk.requiresApproval;

    return {
      actionType: action.type,
      required,
      reason: required
        ? action.risk.blockers[0] ??
          action.risk.reasons[0] ??
          "Workspace safety policy requires human review."
        : "Action is within the workspace safe auto-execution policy.",
      status: required ? "PENDING" : "SKIPPED",
      summary: {
        title: action.title,
        confidence: action.confidence,
        risk: action.risk
      }
    };
  });
}
