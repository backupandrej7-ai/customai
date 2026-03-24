import { z } from "zod";
import { resolveModelRoute } from "@/lib/ai/model-routing-service";
import { OpenRouterProvider } from "@/lib/ai/openrouter-provider";
import { documentQaPrompt } from "@/prompts/document-qa";
import { actionPlannerPrompt } from "@/prompts/action-planner";
import { ProcessingDecision, ProposedActionRecord } from "@/types/domain";
import { StructuredRule } from "@/lib/rules/schema";

const plannerSchema = z.object({
  rationaleSummary: z.string(),
  actions: z.array(
    z.object({
      type: z.enum([
        "APPLY_LABEL",
        "REMOVE_LABEL",
        "MARK_READ",
        "MARK_UNREAD",
        "ARCHIVE",
        "CREATE_DRAFT",
        "REPLY",
        "REPLY_ALL",
        "FORWARD",
        "ESCALATE",
        "NOTIFY",
        "EXTRACT_FACTS",
        "SUMMARIZE",
        "CREATE_TASK",
        "ANSWER_WITH_KNOWLEDGE",
        "REQUEST_APPROVAL"
      ]),
      riskLevel: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
      requiresApproval: z.boolean(),
      confidence: z.number().min(0).max(1),
      title: z.string(),
      payload: z.record(z.unknown()).default({}),
      citations: z.array(
        z.object({
          sourceType: z.enum(["email_body", "attachment", "knowledge_base", "metadata"]),
          sourceId: z.string(),
          excerpt: z.string(),
          locator: z
            .object({
              page: z.number().optional(),
              sheet: z.string().optional(),
              row: z.number().optional(),
              column: z.string().optional()
            })
            .optional()
        })
      )
    })
  )
});

function heuristicActions(input: {
  emailSummary: string;
  matchedRules: Array<{ ruleId: string; rule: StructuredRule }>;
  knowledgeItems: Array<{
    documentId: string;
    title: string;
    excerpt: string;
    citation: {
      page?: number;
      sheetName?: string;
      rowStart?: number;
    };
  }>;
}): ProcessingDecision {
  const actions: ProposedActionRecord[] = [];

  for (const matched of input.matchedRules) {
    for (const action of matched.rule.actions) {
      if (
        matched.rule.actionsForbidden.includes(action.type) ||
        (matched.rule.actionsAllowed.length > 0 && !matched.rule.actionsAllowed.includes(action.type))
      ) {
        continue;
      }

      const citations =
        action.type === "ANSWER_WITH_KNOWLEDGE"
          ? input.knowledgeItems.map((item) => ({
              sourceType: "knowledge_base" as const,
              sourceId: item.documentId,
              excerpt: item.excerpt,
              locator: {
                page: item.citation.page,
                sheet: item.citation.sheetName,
                row: item.citation.rowStart
              }
            }))
          : [
              {
                sourceType: "metadata" as const,
                sourceId: matched.ruleId,
                excerpt: `Matched rule ${matched.rule.name}. ${input.emailSummary}`,
                locator: undefined
              }
            ];

      actions.push({
        type: action.type,
        riskLevel:
          action.type === "ESCALATE" || action.type === "CREATE_TASK"
            ? "HIGH"
            : matched.rule.riskLevel,
        requiresApproval: matched.rule.approvalRequired || action.humanApprovalRequired,
        confidence: 0.82,
        title: matched.rule.name,
        payload: action.config,
        citations
      });
    }
  }

  return {
    matchedRuleIds: input.matchedRules.map((matched) => matched.ruleId),
    rationaleSummary:
      actions.length > 0
        ? "Actions were derived from matched structured rules and supporting document evidence."
        : "No eligible rule actions matched with sufficient confidence.",
    actions,
    escalationNeeded: actions.some((action) => action.type === "ESCALATE")
  };
}

function filterActionsAgainstRules(input: {
  actions: ProposedActionRecord[];
  matchedRules: Array<{ ruleId: string; rule: StructuredRule }>;
}) {
  const allowedActionTypes = new Set(
    input.matchedRules.flatMap((matched) => matched.rule.actionsAllowed)
  );
  const forbiddenActionTypes = new Set(
    input.matchedRules.flatMap((matched) => matched.rule.actionsForbidden)
  );

  return input.actions.filter((action) => {
    if (forbiddenActionTypes.has(action.type)) {
      return false;
    }

    if (allowedActionTypes.size === 0) {
      return input.matchedRules.some((matched) =>
        matched.rule.actions.some((ruleAction) => ruleAction.type === action.type)
      );
    }

    return allowedActionTypes.has(action.type);
  });
}

export async function answerQuestionFromKnowledge(input: {
  workspaceId: string;
  question: string;
  retrievedContext: string;
}) {
  const provider = new OpenRouterProvider();

  if (!process.env.OPENROUTER_API_KEY) {
    return {
      answer: input.retrievedContext,
      confidence: 0.64,
      citations: []
    };
  }

  try {
    const route = await resolveModelRoute(input.workspaceId, "DOCUMENT_QA");
    const { result } = await provider.chatJson<{
      answer: string;
      confidence: number;
      citations: Array<Record<string, unknown>>;
    }>({
      route,
      preferDemoModel: true,
      messages: [
        { role: "system", content: documentQaPrompt.system },
        {
          role: "user",
          content: documentQaPrompt.buildUserPrompt({
            question: input.question,
            retrievedContext: input.retrievedContext
          })
        }
      ]
    });

    return result;
  } catch {
    return {
      answer: input.retrievedContext,
      confidence: 0.55,
      citations: []
    };
  }
}

export async function planProcessingActions(input: {
  workspaceId: string;
  emailSummary: string;
  matchedRules: Array<{ ruleId: string; rule: StructuredRule }>;
  extractedFacts: Record<string, unknown>;
  knowledgeItems: Array<{
    documentId: string;
    title: string;
    excerpt: string;
    citation: {
      page?: number;
      sheetName?: string;
      rowStart?: number;
    };
  }>;
}): Promise<ProcessingDecision> {
  if (!process.env.OPENROUTER_API_KEY) {
    return heuristicActions(input);
  }

  const provider = new OpenRouterProvider();

  try {
    const route = await resolveModelRoute(input.workspaceId, "PLANNING");
    const { result } = await provider.chatJson<z.infer<typeof plannerSchema>>({
      route,
      preferDemoModel: true,
      messages: [
        { role: "system", content: actionPlannerPrompt.system },
        {
          role: "user",
          content: actionPlannerPrompt.buildUserPrompt({
            emailSummary: input.emailSummary,
            matchedRulesJson: JSON.stringify(
              input.matchedRules.map((item) => ({
                ruleId: item.ruleId,
                rule: item.rule
              }))
            ),
            extractedFactsJson: JSON.stringify(input.extractedFacts),
            retrievedKnowledgeJson: JSON.stringify(input.knowledgeItems)
          })
        }
      ]
    });

    const parsed = plannerSchema.parse(result);
    const safeActions = filterActionsAgainstRules({
      actions: parsed.actions,
      matchedRules: input.matchedRules
    }).map((action) => ({
      ...action,
      citations:
        action.citations.length > 0
          ? action.citations
          : [
              {
                sourceType: "metadata" as const,
                sourceId: input.matchedRules[0]?.ruleId ?? "matched-rule",
                excerpt: input.emailSummary
              }
            ]
    }));
    return {
      matchedRuleIds: input.matchedRules.map((matched) => matched.ruleId),
      rationaleSummary:
        safeActions.length > 0
          ? parsed.rationaleSummary
          : "No action was planned because the matched rules did not safely authorize one.",
      actions: safeActions,
      escalationNeeded: safeActions.some((action) => action.type === "ESCALATE")
    };
  } catch {
    return heuristicActions(input);
  }
}
