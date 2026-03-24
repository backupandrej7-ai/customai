import { OrchestrationRunResult } from "@/types/orchestration";

function asRecord(value: unknown) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return {};
}

function asArray(value: unknown) {
  return Array.isArray(value) ? value : [];
}

export interface ProcessingRunViewResult {
  matchedRules: Array<{
    ruleId: string;
    ruleName: string;
  }>;
  facts: Array<{
    key: string;
    label: string;
    value: string;
    evidenceCount: number;
  }>;
  actions: Array<{
    type: string;
    title: string;
    executionModeSuggestion?: string;
  }>;
  evidenceCount: number;
}

export interface ProcessingRunListItem {
  id: string;
  status: string;
  summary?: string | null;
  createdAt: string;
  profileEmail?: string | null;
  matchedRuleId?: string;
  matchedRuleName?: string;
  extractedDataSummary: string;
  structuredResult: ProcessingRunViewResult;
  actions: Array<{
    id: string;
    type: string;
    status: string;
    title?: string | null;
  }>;
  emailMessage?: {
    subject?: string | null;
    fromAddress: string;
  } | null;
}

export function normalizeProcessingRunResult(value: unknown): ProcessingRunViewResult {
  const structured = asRecord(value) as Partial<OrchestrationRunResult>;
  const matchedRules = asArray(structured.matchedRules).map((rule) => {
    const record = asRecord(rule);
    return {
      ruleId: String(record.ruleId ?? ""),
      ruleName: String(record.ruleName ?? record.ruleId ?? "No rule")
    };
  });
  const facts = asArray(structured.facts).map((fact) => {
    const record = asRecord(fact);
    const evidence = asArray(record.evidence);
    return {
      key: String(record.key ?? "fact"),
      label: String(record.label ?? record.key ?? "Fact"),
      value:
        typeof record.value === "string" || typeof record.value === "number" || typeof record.value === "boolean"
          ? String(record.value)
          : JSON.stringify(record.value ?? null),
      evidenceCount: evidence.length
    };
  });
  const actions = asArray(structured.actions).map((action) => {
    const record = asRecord(action);
    return {
      type: String(record.type ?? "UNKNOWN"),
      title: String(record.title ?? record.type ?? "Action"),
      executionModeSuggestion:
        typeof record.executionModeSuggestion === "string"
          ? record.executionModeSuggestion
          : undefined
    };
  });

  return {
    matchedRules,
    facts,
    actions,
    evidenceCount: facts.reduce((count, fact) => count + fact.evidenceCount, 0)
  };
}

export function summarizeExtractedData(result: ProcessingRunViewResult, fallback?: string | null) {
  if (result.facts.length === 0) {
    return fallback ?? "No extracted data";
  }

  return result.facts
    .slice(0, 2)
    .map((fact) => `${fact.key}: ${fact.value}`)
    .join(" | ");
}
