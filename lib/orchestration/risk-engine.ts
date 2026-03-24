import { RiskLevel, RuleMode } from "@/types/domain";
import {
  ExtractedFactRecord,
  MatchedRuleRecord,
  OrchestrationActionRecord,
  RiskAssessmentRecord
} from "@/types/orchestration";

const autoLabelActionTypes = new Set([
  "APPLY_LABEL",
  "REMOVE_LABEL",
  "MARK_READ",
  "MARK_UNREAD",
  "ARCHIVE"
]);

const autoDraftActionTypes = new Set(["CREATE_DRAFT", "ANSWER_WITH_KNOWLEDGE"]);
const outboundSendActionTypes = new Set(["REPLY", "REPLY_ALL", "FORWARD"]);
const alwaysManualActionTypes = new Set(["ESCALATE", "CREATE_TASK", "REQUEST_APPROVAL"]);

function baseRiskForAction(actionType: string): number {
  switch (actionType) {
    case "APPLY_LABEL":
    case "REMOVE_LABEL":
    case "MARK_READ":
    case "MARK_UNREAD":
    case "ARCHIVE":
    case "SUMMARIZE":
    case "EXTRACT_FACTS":
    case "ANSWER_WITH_KNOWLEDGE":
      return 20;
    case "CREATE_DRAFT":
    case "REPLY":
    case "REPLY_ALL":
    case "FORWARD":
    case "CREATE_TASK":
    case "ESCALATE":
    case "NOTIFY":
      return 48;
    case "REQUEST_APPROVAL":
      return 35;
    default:
      return 60;
  }
}

function ruleAllowsAutomaticAction(mode: RuleMode, actionType: string) {
  switch (mode) {
    case "AUTO_LABEL_ONLY":
      return autoLabelActionTypes.has(actionType);
    case "AUTO_DRAFT":
      return autoDraftActionTypes.has(actionType);
    case "FULL_AUTO_LOW_RISK":
      return actionType !== "REQUEST_APPROVAL";
    case "SUGGEST_ONLY":
    default:
      return false;
  }
}

function levelFromScore(score: number): RiskLevel {
  if (score >= 85) {
    return "CRITICAL";
  }
  if (score >= 65) {
    return "HIGH";
  }
  if (score >= 35) {
    return "MEDIUM";
  }
  return "LOW";
}

export function isActionAutoAuthorizedByRules(input: {
  actionType: string;
  matchedRules: MatchedRuleRecord[];
}) {
  return input.matchedRules.some(
    (rule) => rule.actions.includes(input.actionType) && ruleAllowsAutomaticAction(rule.mode, input.actionType)
  );
}

export function canActionAutoExecute(input: {
  actionType: string;
  matchedRules: MatchedRuleRecord[];
  workspacePolicy?: Record<string, unknown>;
}) {
  return input.workspacePolicy?.autoExecute === true || isActionAutoAuthorizedByRules(input);
}

export function canActionSendAutomatically(input: {
  actionType: string;
  matchedRules: MatchedRuleRecord[];
  workspacePolicy?: Record<string, unknown>;
}) {
  if (!outboundSendActionTypes.has(input.actionType)) {
    return true;
  }

  return input.workspacePolicy?.allowAutoSend === true && canActionAutoExecute(input);
}

export function resolveExecutionModeSuggestion(input: {
  actionType: string;
  matchedRules: MatchedRuleRecord[];
  workspacePolicy?: Record<string, unknown>;
  risk: RiskAssessmentRecord;
}): OrchestrationActionRecord["executionModeSuggestion"] {
  if (input.risk.requiresApproval || input.risk.blockers.length > 0) {
    return "REQUIRE_APPROVAL";
  }

  if (canActionAutoExecute(input) && canActionSendAutomatically(input)) {
    return "AUTO_EXECUTE";
  }

  return "SIMULATE";
}

export function scoreActionRisk(input: {
  action: {
    type: string;
    confidence: number;
    evidenceCount: number;
  };
  matchedRules: MatchedRuleRecord[];
  facts: ExtractedFactRecord[];
  workspacePolicy?: Record<string, unknown>;
}): RiskAssessmentRecord {
  const reasons: string[] = [];
  const blockers: string[] = [];
  let score = baseRiskForAction(input.action.type);
  const autoAuthorizedByRules = isActionAutoAuthorizedByRules({
    actionType: input.action.type,
    matchedRules: input.matchedRules
  });
  const autoExecutionEnabled = canActionAutoExecute({
    actionType: input.action.type,
    matchedRules: input.matchedRules,
    workspacePolicy: input.workspacePolicy
  });
  const canSendAutomatically = canActionSendAutomatically({
    actionType: input.action.type,
    matchedRules: input.matchedRules,
    workspacePolicy: input.workspacePolicy
  });

  if (input.matchedRules.some((rule) => rule.riskLevel === "HIGH" || rule.riskLevel === "CRITICAL")) {
    score += 15;
    reasons.push("Matched high-risk rule.");
  }

  if (input.action.confidence < 0.75) {
    score += 14;
    reasons.push("Model confidence is below 0.75.");
  }

  if (input.action.evidenceCount < 2) {
    score += 10;
    reasons.push("Limited supporting evidence.");
  }

  if (input.facts.some((fact) => fact.key === "vip_flag" && fact.value === true)) {
    score += 12;
    reasons.push("VIP customer handling requires additional care.");
  }

  if (input.facts.some((fact) => fact.key === "complaint_detected" && fact.value === true)) {
    score += 8;
    reasons.push("Complaint workflow detected.");
  }

  if (!autoExecutionEnabled) {
    score += 10;
    reasons.push("Workspace policy prefers human review.");
  }

  const level = levelFromScore(score);
  const requiresApproval =
    level === "HIGH" ||
    level === "CRITICAL" ||
    alwaysManualActionTypes.has(input.action.type) ||
    (outboundSendActionTypes.has(input.action.type) && !canSendAutomatically) ||
    (!autoAuthorizedByRules &&
      input.matchedRules.some((rule) => rule.approvalRequired) &&
      !autoLabelActionTypes.has(input.action.type) &&
      !autoDraftActionTypes.has(input.action.type));

  if (
    input.action.type !== "APPLY_LABEL" &&
    input.action.type !== "SUMMARIZE" &&
    input.action.confidence < 0.65
  ) {
    blockers.push("Confidence is too low for automatic execution.");
  }

  if (outboundSendActionTypes.has(input.action.type) && input.workspacePolicy?.allowAutoSend !== true) {
    blockers.push("Outbound sending is disabled by policy.");
  }

  return {
    score: Math.min(99, score),
    level,
    requiresApproval,
    reasons,
    blockers
  };
}

export function summarizeRunRisk(actions: OrchestrationActionRecord[]): RiskAssessmentRecord {
  const highest = actions.reduce<RiskAssessmentRecord>(
    (current, action) => (action.risk.score > current.score ? action.risk : current),
    {
      score: 5,
      level: "LOW",
      requiresApproval: false,
      reasons: ["No risky actions proposed."],
      blockers: []
    }
  );

  return {
    score: highest.score,
    level: highest.level,
    requiresApproval: actions.some((action) => action.risk.requiresApproval),
    reasons: actions.flatMap((action) => action.risk.reasons).slice(0, 8),
    blockers: actions.flatMap((action) => action.risk.blockers).slice(0, 8)
  };
}
