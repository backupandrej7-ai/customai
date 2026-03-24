import { StructuredRule } from "@/lib/rules/schema";
import {
  evaluateStructuredRule,
  RuleEvaluationRecord
} from "@/lib/rules/policy-evaluation-engine";
import { EmailContentRecord, ExtractedEmailFacts } from "@/types/domain";

export function evaluateRuleMatch(input: {
  rule: StructuredRule;
  email: EmailContentRecord;
  facts: ExtractedEmailFacts;
  ruleId?: string;
}): RuleEvaluationRecord {
  return evaluateStructuredRule(input);
}

export function doesRuleMatch(input: {
  rule: StructuredRule;
  email: EmailContentRecord;
  facts: ExtractedEmailFacts;
}) {
  return evaluateStructuredRule(input).ruleMatched;
}
