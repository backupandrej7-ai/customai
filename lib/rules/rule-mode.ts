import { RuleMode } from "@/types/domain";
import { StructuredRule } from "@/lib/rules/schema";

const autoLabelActionTypes = new Set([
  "APPLY_LABEL",
  "REMOVE_LABEL",
  "MARK_READ",
  "MARK_UNREAD",
  "ARCHIVE"
]);

const autoDraftActionTypes = new Set(["CREATE_DRAFT", "ANSWER_WITH_KNOWLEDGE"]);

export function inferRuleModeFromStructuredRule(rule?: StructuredRule | null): RuleMode {
  const actionTypes = rule?.actions.map((action) => action.type) ?? [];

  if (actionTypes.length === 0) {
    return "SUGGEST_ONLY";
  }

  if (actionTypes.some((action) => ["REPLY", "REPLY_ALL", "FORWARD", "ESCALATE", "CREATE_TASK"].includes(action))) {
    return "SUGGEST_ONLY";
  }

  if (actionTypes.every((action) => autoLabelActionTypes.has(action))) {
    return "AUTO_LABEL_ONLY";
  }

  if (actionTypes.every((action) => autoDraftActionTypes.has(action))) {
    return "AUTO_DRAFT";
  }

  return "FULL_AUTO_LOW_RISK";
}

export function getEffectiveRuleMode(input: {
  mode: RuleMode;
  status?: string;
  parsedRule?: StructuredRule | null;
}): RuleMode {
  if (input.mode !== "SUGGEST_ONLY" || input.status !== "DRAFT") {
    return input.mode;
  }

  const inferredMode = inferRuleModeFromStructuredRule(input.parsedRule);
  return inferredMode === "SUGGEST_ONLY" ? input.mode : inferredMode;
}
