import { z } from "zod";
import { env } from "@/lib/env";
import { OpenRouterProvider } from "@/lib/ai/openrouter-provider";
import { resolveModelRoute } from "@/lib/ai/model-routing-service";
import { ChatProfile, ChatRule } from "@/lib/chat/data";
import {
  ChatIntent,
  ChatRouteResult,
  ChatSessionContext,
  chatIntentSchema
} from "@/lib/chat/schema";
import { normalizeWhitespace, tokenizeSearchTerms, uniqueStrings } from "@/lib/utils/text";

const emailPattern = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;

const aiRouteSchema = z.object({
  intent: chatIntentSchema,
  profileEmail: z.string().email().optional(),
  ruleQuery: z.string().min(1).max(160).optional(),
  documentQuery: z.string().min(1).max(160).optional()
});

function normalize(value: string) {
  return normalizeWhitespace(value).toLowerCase();
}

function hasAny(normalizedMessage: string, candidates: string[]) {
  return candidates.some((candidate) => normalizedMessage.includes(candidate));
}

function extractEmails(message: string) {
  return Array.from(new Set(message.match(emailPattern) ?? [])).map((email) => email.toLowerCase());
}

function scoreRuleMatch(message: string, rule: ChatRule) {
  const normalizedMessage = normalize(message);
  const exactName = normalize(rule.name);
  const naturalLanguage = normalize(rule.naturalLanguage);

  if (normalizedMessage.includes(exactName)) {
    return 100;
  }

  const terms = tokenizeSearchTerms(message);
  const haystack = `${exactName} ${naturalLanguage}`;

  return terms.reduce((score, term) => score + (haystack.includes(term) ? 1 : 0), 0);
}

function resolveProfileEmails(
  message: string,
  profiles: ChatProfile[],
  context?: ChatSessionContext
) {
  const normalizedMessage = normalize(message);
  const directEmails = extractEmails(message);
  const matched = profiles
    .filter((profile) => {
      const normalizedEmail = profile.emailAddress.toLowerCase();
      const normalizedName = normalize(profile.displayName ?? "");

      return (
        directEmails.includes(normalizedEmail) ||
        (normalizedName.length > 2 && normalizedMessage.includes(normalizedName))
      );
    })
    .map((profile) => profile.emailAddress.toLowerCase());

  if (matched.length > 0) {
    return uniqueStrings(matched);
  }

  if (
    hasAny(normalizedMessage, ["this profile", "this account", "that profile", "that account"]) &&
    context?.activeProfileEmail
  ) {
    return [context.activeProfileEmail];
  }

  if (
    hasAny(normalizedMessage, ["other profile", "other account"]) &&
    context?.activeProfileEmail
  ) {
    const alternatives = context.referencedProfileEmails.filter(
      (email) => email !== context.activeProfileEmail
    );

    if (alternatives.length > 0) {
      return alternatives.slice(0, 1);
    }

    const otherProfiles = profiles
      .map((profile) => profile.emailAddress.toLowerCase())
      .filter((email) => email !== context.activeProfileEmail);

    if (otherProfiles.length === 1) {
      return otherProfiles;
    }
  }

  return [];
}

function resolveRuleQuery(message: string, rules: ChatRule[], context?: ChatSessionContext) {
  const normalizedMessage = normalize(message);

  if (
    hasAny(normalizedMessage, ["this rule", "that rule"]) &&
    (context?.activeRuleName || context?.activeRuleId)
  ) {
    return context.activeRuleName ?? context.activeRuleId;
  }

  const scored = rules
    .map((rule) => ({
      rule,
      score: scoreRuleMatch(message, rule)
    }))
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score);

  return scored[0]?.rule.name;
}

function resolveDocumentQuery(message: string) {
  const normalizedMessage = normalize(message);
  const prefixes = [
    "search the uploaded docs for ",
    "search uploaded docs for ",
    "search documents for ",
    "search docs for ",
    "which document mentions ",
    "which documents mention ",
    "find documents about ",
    "find docs about "
  ];

  for (const prefix of prefixes) {
    const index = normalizedMessage.indexOf(prefix);
    if (index >= 0) {
      return message.slice(index + prefix.length).replace(/[?.!]+$/, "").trim();
    }
  }

  return undefined;
}

function resolveDeterministicIntent(input: {
  message: string;
  profiles: ChatProfile[];
  rules: ChatRule[];
  context?: ChatSessionContext;
}): ChatRouteResult {
  const normalizedMessage = normalize(input.message);
  const profileEmails = resolveProfileEmails(input.message, input.profiles, input.context);
  const ruleQuery = resolveRuleQuery(input.message, input.rules, input.context);
  const documentQuery = resolveDocumentQuery(input.message);
  const isProfileFollowUp = hasAny(normalizedMessage, [
    "this profile",
    "this account",
    "other profile",
    "other account"
  ]);

  if (isProfileFollowUp && input.context?.lastIntent) {
    if (
      input.context.lastIntent === "RULES_BY_PROFILE" ||
      input.context.lastIntent === "LATEST_EMAIL_DATA" ||
      input.context.lastIntent === "RECENT_ACTIONS"
    ) {
      return {
        intent: input.context.lastIntent,
        profileEmails,
        ruleQuery,
        documentQuery
      };
    }
  }

  if (hasAny(normalizedMessage, ["what can supreme ai do", "what can the app do", "capabilities"])) {
    return {
      intent: "CAPABILITIES",
      profileEmails
    };
  }

  if (hasAny(normalizedMessage, ["what is missing", "what's missing", "missing setup"])) {
    return {
      intent: "MISSING_SETUP",
      profileEmails
    };
  }

  if (
    hasAny(normalizedMessage, [
      "workspace summary",
      "summarize everything",
      "summarise everything",
      "what is configured",
      "summarize the workspace",
      "summary of the workspace"
    ])
  ) {
    return {
      intent: "WORKSPACE_SUMMARY",
      profileEmails
    };
  }

  if (
    documentQuery ||
    hasAny(normalizedMessage, ["uploaded docs", "uploaded documents", "knowledge do we have", "document mentions"])
  ) {
    return {
      intent: "DOCUMENT_SEARCH",
      profileEmails,
      ruleQuery,
      documentQuery
    };
  }

  if (hasAny(normalizedMessage, ["what happened recently", "recently in the system", "recent activity"])) {
    return {
      intent: "RECENT_ACTIVITY",
      profileEmails
    };
  }

  if (
    hasAny(normalizedMessage, [
      "connected accounts",
      "connected email accounts",
      "which email accounts are connected",
      "how many profiles",
      "which profiles",
      "connected profiles"
    ])
  ) {
    return {
      intent: "CONNECTED_ACCOUNTS",
      profileEmails
    };
  }

  if (hasAny(normalizedMessage, ["admin email", "which profile is active", "configured for this workspace"])) {
    return {
      intent: "ACCOUNT_INFO",
      profileEmails
    };
  }

  if (hasAny(normalizedMessage, ["compare rules between", "compare rules"])) {
    return {
      intent: "PROFILE_COMPARISON",
      profileEmails
    };
  }

  if (hasAny(normalizedMessage, ["most rules"])) {
    return {
      intent: "PROFILE_RULE_LEADER",
      profileEmails
    };
  }

  if (hasAny(normalizedMessage, ["what does this rule do", "explain this rule", "simple words"])) {
    return {
      intent: "RULE_EXPLANATION",
      profileEmails,
      ruleQuery
    };
  }

  if (
    hasAny(normalizedMessage, [
      "latest saved rule",
      "rules for",
      "show me the rules",
      "which profile has rules",
      "urgent invoice rules",
      "does this profile have any"
    ]) ||
    (normalizedMessage.includes("rule") && profileEmails.length > 0)
  ) {
    return {
      intent: profileEmails.length > 0 ? "RULES_BY_PROFILE" : "ALL_RULES",
      profileEmails,
      ruleQuery
    };
  }

  if (
    hasAny(normalizedMessage, [
      "what actions were taken",
      "recent actions",
      "created drafts",
      "labeled by ai",
      "labelled by ai"
    ])
  ) {
    return {
      intent: "RECENT_ACTIONS",
      profileEmails,
      ruleQuery
    };
  }

  if (
    hasAny(normalizedMessage, [
      "matched this rule",
      "triggered the",
      "show emails that matched",
      "which emails triggered"
    ]) &&
    ruleQuery
  ) {
    return {
      intent: "EMAILS_BY_RULE",
      profileEmails,
      ruleQuery
    };
  }

  if (
    hasAny(normalizedMessage, [
      "latest email data",
      "processed email data",
      "extracted from emails today",
      "show me the latest processed email data",
      "extracted data",
      "processed emails"
    ])
  ) {
    return {
      intent: "LATEST_EMAIL_DATA",
      profileEmails,
      ruleQuery
    };
  }

  if (normalizedMessage.includes("rule")) {
    return {
      intent: profileEmails.length > 0 ? "RULES_BY_PROFILE" : "ALL_RULES",
      profileEmails,
      ruleQuery
    };
  }

  return {
    intent: "UNKNOWN",
    profileEmails,
    ruleQuery,
    documentQuery
  };
}

async function resolveAiIntent(input: {
  workspaceId: string;
  message: string;
  context?: ChatSessionContext;
  profiles: ChatProfile[];
  rules: ChatRule[];
}): Promise<ChatRouteResult | null> {
  if (!env.OPENROUTER_API_KEY) {
    return null;
  }

  try {
    const route = await resolveModelRoute(input.workspaceId, "CLASSIFICATION");
    const provider = new OpenRouterProvider();
    const profileOptions = input.profiles.map((profile) => profile.emailAddress).slice(0, 12);
    const ruleOptions = input.rules.map((rule) => rule.name).slice(0, 12);
    const { result } = await provider.chatSchema(
      {
        route,
        messages: [
          {
            role: "system",
            content: [
              "Classify the workspace chatbot query into one supported intent.",
              `Valid intents: ${chatIntentSchema.options.join(", ")}.`,
              "Prefer UNKNOWN when unsupported or ambiguous.",
              "Return JSON only."
            ].join(" ")
          },
          {
            role: "user",
            content: JSON.stringify({
              message: input.message,
              context: input.context ?? null,
              profiles: profileOptions,
              rules: ruleOptions
            })
          }
        ]
      },
      aiRouteSchema
    );

    return {
      intent: result.intent,
      profileEmails: result.profileEmail ? [result.profileEmail.toLowerCase()] : [],
      ruleQuery: result.ruleQuery,
      documentQuery: result.documentQuery
    };
  } catch {
    return null;
  }
}

export async function resolveChatIntent(input: {
  workspaceId: string;
  message: string;
  profiles: ChatProfile[];
  rules: ChatRule[];
  context?: ChatSessionContext;
}): Promise<ChatRouteResult> {
  const deterministic = resolveDeterministicIntent(input);
  if (deterministic.intent !== "UNKNOWN") {
    return deterministic;
  }

  const aiResult = await resolveAiIntent(input);
  if (aiResult) {
    return {
      ...deterministic,
      ...aiResult,
      profileEmails: aiResult.profileEmails.length > 0 ? aiResult.profileEmails : deterministic.profileEmails
    };
  }

  return deterministic;
}

export function deriveFollowUpContext(input: {
  route: ChatRouteResult;
  rules: ChatRule[];
  context?: ChatSessionContext;
}): ChatSessionContext {
  const matchedRule = input.route.ruleQuery
    ? input.rules.find((rule) => rule.name.toLowerCase() === input.route.ruleQuery?.toLowerCase())
    : undefined;

  return {
    activeProfileEmail: input.route.profileEmails[0] ?? input.context?.activeProfileEmail,
    activeRuleId: matchedRule?.id ?? input.context?.activeRuleId,
    activeRuleName: matchedRule?.name ?? input.context?.activeRuleName,
    referencedProfileEmails: uniqueStrings([
      ...(input.route.profileEmails.length > 0
        ? input.route.profileEmails
        : input.context?.referencedProfileEmails ?? []),
      ...(input.context?.activeProfileEmail ? [input.context.activeProfileEmail] : [])
    ]).slice(0, 4),
    lastIntent: input.route.intent
  };
}

export function isAccountIntent(intent: ChatIntent) {
  return intent === "CONNECTED_ACCOUNTS" || intent === "ACCOUNT_INFO";
}
