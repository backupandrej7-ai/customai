import { ActionType } from "@prisma/client";
import { AppError } from "@/lib/errors";
import { asRecord } from "@/lib/utils/json";
import { normalizeWhitespace, tokenizeSearchTerms } from "@/lib/utils/text";
import {
  ChatProfile,
  ChatRule,
  ChatWorkspaceSummary,
  getChatCatalog,
  getDocumentSearchResults,
  getRecentActions,
  getRecentAuditActivity,
  getRecentProcessingRuns,
  getWorkspaceSummary
} from "@/lib/chat/data";
import { deriveFollowUpContext, resolveChatIntent } from "@/lib/chat/router";
import {
  ChatReference,
  ChatRequest,
  ChatResponse,
  ChatRouteResult,
  ChatSessionContext
} from "@/lib/chat/schema";

function formatDate(value?: string | Date | null) {
  if (!value) {
    return "unknown date";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(new Date(value));
}

function normalize(value: string) {
  return normalizeWhitespace(value).toLowerCase();
}

function createReferences(...groups: ChatReference[][]) {
  return groups.flat().slice(0, 12);
}

function profileReference(profile: ChatProfile): ChatReference {
  return {
    kind: "profile",
    id: profile.id,
    label: profile.emailAddress
  };
}

function ruleReference(rule: ChatRule): ChatReference {
  return {
    kind: "rule",
    id: rule.id,
    label: rule.name
  };
}

function getRuleActionTypes(rule: ChatRule) {
  const parsedRule = asRecord(rule.parsedRule);
  const actions = Array.isArray(parsedRule.actions) ? parsedRule.actions : [];

  return actions
    .map((value) => {
      const action = asRecord(value);
      return typeof action.type === "string" ? action.type : null;
    })
    .filter((value): value is string => Boolean(value));
}

function describeRule(rule: ChatRule) {
  const actionTypes = getRuleActionTypes(rule);
  const profileScope =
    rule.linkedProfileEmails.length > 0
      ? `for ${rule.linkedProfileEmails.join(", ")}`
      : "across the workspace";
  const actions =
    actionTypes.length > 0 ? actionTypes.join(", ").replaceAll("_", " ").toLowerCase() : "no actions yet";

  return `${rule.name} (${rule.status}, ${rule.mode}) is scoped ${profileScope} and is configured to ${actions}.`;
}

function findProfilesForRoute(
  route: ChatRouteResult,
  profiles: ChatProfile[],
  context?: ChatSessionContext
) {
  const explicitMatches = profiles.filter((profile) =>
    route.profileEmails.includes(profile.emailAddress.toLowerCase())
  );

  if (explicitMatches.length > 0) {
    return explicitMatches;
  }

  if (context?.activeProfileEmail) {
    const active = profiles.find(
      (profile) => profile.emailAddress.toLowerCase() === context.activeProfileEmail?.toLowerCase()
    );

    if (active) {
      return [active];
    }
  }

  if (profiles.length === 1) {
    return profiles;
  }

  return [];
}

function findMatchingRules(rules: ChatRule[], query?: string, profileEmails?: string[]) {
  const normalizedQuery = query ? normalize(query) : "";
  const terms = query ? tokenizeSearchTerms(query) : [];

  return rules
    .filter((rule) =>
      profileEmails && profileEmails.length > 0
        ? rule.linkedProfileEmails.some((email) => profileEmails.includes(email.toLowerCase()))
        : true
    )
    .filter((rule) => {
      if (!normalizedQuery) {
        return true;
      }

      const haystack = normalize(`${rule.name} ${rule.naturalLanguage}`);
      return normalizedQuery.includes(normalize(rule.name)) || terms.every((term) => haystack.includes(term));
    })
    .sort((left, right) => {
      if (left.createdAt === right.createdAt) {
        return left.priority - right.priority;
      }

      return right.createdAt.localeCompare(left.createdAt);
    });
}

function buildRulesByProfileAnswer(profile: ChatProfile, rules: ChatRule[], query?: string) {
  if (rules.length === 0) {
    return {
      answer: `I couldn't find any saved rules for ${profile.emailAddress}${query ? ` that match "${query}"` : ""}.`,
      suggestions: ["Connected accounts", "Latest email data", "Workspace summary"]
    };
  }

  const intro =
    query && rules.length === 1 && normalize(query).includes("latest saved rule")
      ? `The latest saved rule for ${profile.emailAddress} is ${rules[0]?.name ?? "the newest saved rule"}.`
      : `I found ${rules.length} rule${rules.length === 1 ? "" : "s"} for ${profile.emailAddress}.`;
  const items = rules
    .slice(0, 6)
    .map((rule) => `- ${describeRule(rule)} Saved ${formatDate(rule.createdAt)}.`)
    .join("\n");

  return {
    answer: `${intro}\n${items}`,
    suggestions: ["Latest email data", "Recent actions", "Workspace summary"]
  };
}

function buildAllRulesAnswer(rules: ChatRule[]) {
  if (rules.length === 0) {
    return {
      answer: "There are no saved rules in this workspace yet.",
      suggestions: ["Connected accounts", "Workspace summary", "Latest email data"]
    };
  }

  const items = rules
    .slice(0, 8)
    .map((rule) => {
      const scope = rule.linkedProfileEmails.length > 0 ? rule.linkedProfileEmails.join(", ") : "workspace-wide";
      return `- ${rule.name}: ${rule.naturalLanguage} (${scope})`;
    })
    .join("\n");

  return {
    answer: `This workspace currently has ${rules.length} saved rule${rules.length === 1 ? "" : "s"}.\n${items}`,
    suggestions: ["Rules by profile", "Connected accounts", "Workspace summary"]
  };
}

function buildProcessingRunAnswer(
  runs: Awaited<ReturnType<typeof getRecentProcessingRuns>>,
  emptyMessage: string
) {
  if (runs.length === 0) {
    return emptyMessage;
  }

  return runs
    .slice(0, 6)
    .map((run) => {
      const actionSummary =
        run.actions.length > 0
          ? run.actions
              .map((action) => `${action.type.replaceAll("_", " ").toLowerCase()} (${action.status.toLowerCase()})`)
              .join(", ")
          : "no actions recorded";

      return `- ${run.emailSubject ?? "Untitled email"} from ${run.fromAddress} on ${formatDate(run.createdAt)} matched ${run.matchedRuleName ?? "no rule"} and extracted ${run.extractedDataSummary}. Actions: ${actionSummary}.`;
    })
    .join("\n");
}

function resolveMissingSetup(summary: ChatWorkspaceSummary) {
  const missing: string[] = [];

  if (summary.profiles.length === 0) {
    missing.push("no connected email profiles");
  }

  if (summary.rules.length === 0) {
    missing.push("no saved rules");
  }

  if (summary.documentsCount === 0) {
    missing.push("no uploaded document knowledge");
  }

  if (summary.processingRunsCount === 0) {
    missing.push("no processing history yet");
  }

  return missing;
}

export async function answerWorkspaceChat(
  workspaceId: string,
  request: ChatRequest,
  session: {
    email: string;
  }
): Promise<ChatResponse> {
  const catalog = await getChatCatalog(workspaceId);
  const route = await resolveChatIntent({
    workspaceId,
    message: request.message,
    profiles: catalog.profiles,
    rules: catalog.rules,
    context: request.context
  });
  const nextContext = deriveFollowUpContext({
    route,
    rules: catalog.rules,
    context: request.context
  });

  switch (route.intent) {
    case "CONNECTED_ACCOUNTS": {
      if (catalog.profiles.length === 0) {
        return {
          answer: "There are no connected email accounts in this workspace yet.",
          intent: route.intent,
          suggestions: ["Workspace summary", "Rules by profile", "Latest email data"],
          context: nextContext,
          references: []
        };
      }

      const lines = catalog.profiles.map((profile) => {
        const status = profile.status.toLowerCase().replaceAll("_", " ");
        return `- ${profile.emailAddress} (${profile.provider}, ${status})${profile.lastSyncedAt ? ` last synced ${formatDate(profile.lastSyncedAt)}` : ""}`;
      });

      return {
        answer: `This workspace has ${catalog.profiles.length} connected email profile${catalog.profiles.length === 1 ? "" : "s"}.\n${lines.join("\n")}`,
        intent: route.intent,
        suggestions: ["Rules by profile", "Latest email data", "Workspace summary"],
        context: nextContext,
        references: catalog.profiles.map(profileReference).slice(0, 8)
      };
    }

    case "ACCOUNT_INFO": {
      const summary = await getWorkspaceSummary(workspaceId);
      const activeProfile =
        findProfilesForRoute(route, summary.profiles, nextContext)[0] ??
        summary.profiles.find((profile) => profile.status === "ACTIVE") ??
        summary.profiles[0];

      const lines = [
        `Workspace: ${summary.workspace.name} (${summary.workspace.plan}).`,
        `Admin email${summary.adminEmails.length === 1 ? "" : "s"}: ${summary.adminEmails.length > 0 ? summary.adminEmails.join(", ") : session.email}.`,
        `Connected profiles: ${summary.profiles.length}.`,
        activeProfile ? `Active profile in view: ${activeProfile.emailAddress}.` : "No active profile is connected yet.",
        `Rules: ${summary.rules.length}. Documents: ${summary.documentsCount}. Processing runs: ${summary.processingRunsCount}.`
      ];

      return {
        answer: lines.join("\n"),
        intent: route.intent,
        suggestions: ["Connected accounts", "Rules by profile", "Workspace summary"],
        context: {
          ...nextContext,
          activeProfileEmail: activeProfile?.emailAddress.toLowerCase() ?? nextContext.activeProfileEmail
        },
        references: createReferences(
          activeProfile ? [profileReference(activeProfile)] : [],
          summary.adminEmails.length > 0
            ? [
                {
                  kind: "workspace",
                  id: summary.workspace.id,
                  label: summary.workspace.name
                }
              ]
            : []
        )
      };
    }

    case "RULES_BY_PROFILE": {
      const targetProfile = findProfilesForRoute(route, catalog.profiles, request.context)[0];

      if (!targetProfile) {
        throw new AppError(
          catalog.profiles.length === 0
            ? "There are no connected profiles to check rules against yet."
            : "Please mention which connected profile you want rules for.",
          400
        );
      }

      const matchingRules = findMatchingRules(
        catalog.rules,
        route.ruleQuery,
        [targetProfile.emailAddress.toLowerCase()]
      );
      const response = buildRulesByProfileAnswer(targetProfile, matchingRules, request.message);

      return {
        answer: response.answer,
        intent: route.intent,
        suggestions: response.suggestions,
        context: {
          ...nextContext,
          activeProfileEmail: targetProfile.emailAddress.toLowerCase()
        },
        references: createReferences(
          [profileReference(targetProfile)],
          matchingRules.slice(0, 6).map(ruleReference)
        )
      };
    }

    case "ALL_RULES": {
      const matchingRules = findMatchingRules(catalog.rules, route.ruleQuery);
      const response = buildAllRulesAnswer(matchingRules);

      return {
        answer: response.answer,
        intent: route.intent,
        suggestions: response.suggestions,
        context: nextContext,
        references: matchingRules.slice(0, 8).map(ruleReference)
      };
    }

    case "PROFILE_COMPARISON": {
      const profiles = findProfilesForRoute(route, catalog.profiles, request.context);
      const comparisonProfiles =
        profiles.length >= 2
          ? profiles.slice(0, 2)
          : catalog.profiles.length === 2
            ? catalog.profiles
            : [];

      if (comparisonProfiles.length < 2) {
        throw new AppError("Please name the two profiles you want to compare.", 400);
      }

      const lines = comparisonProfiles.map((profile) => {
        const count = catalog.rules.filter((rule) =>
          rule.linkedProfileEmails.includes(profile.emailAddress)
        ).length;
        return `- ${profile.emailAddress}: ${count} rule${count === 1 ? "" : "s"}`;
      });

      return {
        answer: `Here is the current rule comparison.\n${lines.join("\n")}`,
        intent: route.intent,
        suggestions: ["Rules by profile", "Latest email data", "Recent actions"],
        context: {
          ...nextContext,
          activeProfileEmail: comparisonProfiles[0]?.emailAddress.toLowerCase()
        },
        references: comparisonProfiles.map(profileReference)
      };
    }

    case "PROFILE_RULE_LEADER": {
      const counts = catalog.profiles
        .map((profile) => ({
          profile,
          ruleCount: catalog.rules.filter((rule) =>
            rule.linkedProfileEmails.includes(profile.emailAddress)
          ).length
        }))
        .sort((left, right) => right.ruleCount - left.ruleCount);
      const leader = counts[0];

      if (!leader) {
        return {
          answer: "There are no connected profiles yet, so there is no rule leader to compare.",
          intent: route.intent,
          suggestions: ["Connected accounts", "Workspace summary", "Rules by profile"],
          context: nextContext,
          references: []
        };
      }

      const breakdown = counts
        .slice(0, 5)
        .map((entry) => `- ${entry.profile.emailAddress}: ${entry.ruleCount} rule${entry.ruleCount === 1 ? "" : "s"}`)
        .join("\n");

      return {
        answer: `${leader.profile.emailAddress} currently has the most rules with ${leader.ruleCount}.\n${breakdown}`,
        intent: route.intent,
        suggestions: ["Rules by profile", "Connected accounts", "Latest email data"],
        context: {
          ...nextContext,
          activeProfileEmail: leader.profile.emailAddress.toLowerCase()
        },
        references: counts.slice(0, 5).map((entry) => profileReference(entry.profile))
      };
    }

    case "RULE_EXPLANATION": {
      const rule = findMatchingRules(catalog.rules, route.ruleQuery)[0];

      if (!rule) {
        throw new AppError("I couldn't tell which rule you want explained.", 400);
      }

      const actionTypes = getRuleActionTypes(rule);
      const scope =
        rule.linkedProfileEmails.length > 0
          ? rule.linkedProfileEmails.join(", ")
          : "the whole workspace";
      const actionSummary =
        actionTypes.length > 0
          ? actionTypes.map((type) => type.replaceAll("_", " ").toLowerCase()).join(", ")
          : "no actions";

      return {
        answer: `${rule.name} watches ${scope}. In simple words: ${rule.naturalLanguage}. If it matches, it is set to handle actions like ${actionSummary}.`,
        intent: route.intent,
        suggestions: ["Show emails that matched this rule", "Recent actions", "Workspace summary"],
        context: {
          ...nextContext,
          activeRuleId: rule.id,
          activeRuleName: rule.name
        },
        references: [ruleReference(rule)]
      };
    }

    case "LATEST_EMAIL_DATA": {
      const targetProfiles = findProfilesForRoute(route, catalog.profiles, request.context);
      const runs = await getRecentProcessingRuns(workspaceId, {
        limit: 10,
        profileEmails: targetProfiles.map((profile) => profile.emailAddress)
      });
      const filteredRuns =
        route.ruleQuery && !normalize(request.message).includes("today")
          ? runs.filter((run) =>
              normalize(`${run.matchedRuleName ?? ""} ${run.matchedRuleId ?? ""}`).includes(
                normalize(route.ruleQuery ?? "")
              )
            )
          : runs;
      const answer = buildProcessingRunAnswer(
        filteredRuns,
        targetProfiles.length > 0
          ? `I couldn't find processed email data yet for ${targetProfiles[0]?.emailAddress}.`
          : "I couldn't find recent processed email data in this workspace yet."
      );

      return {
        answer,
        intent: route.intent,
        suggestions: ["Recent actions", "Rules by profile", "Workspace summary"],
        context: {
          ...nextContext,
          activeProfileEmail:
            targetProfiles[0]?.emailAddress.toLowerCase() ?? nextContext.activeProfileEmail
        },
        references: filteredRuns.slice(0, 6).map((run) => ({
          kind: "processing_run",
          id: run.id,
          label: run.emailSubject ?? run.id
        }))
      };
    }

    case "EMAILS_BY_RULE": {
      const rule = findMatchingRules(catalog.rules, route.ruleQuery)[0];

      if (!rule) {
        throw new AppError("I couldn't find the rule you want to inspect.", 400);
      }

      const runs = await getRecentProcessingRuns(workspaceId, {
        limit: 20
      });
      const matchingRuns = runs.filter(
        (run) => run.matchedRuleId === rule.id || normalize(run.matchedRuleName ?? "") === normalize(rule.name)
      );

      return {
        answer:
          matchingRuns.length === 0
            ? `I couldn't find recent processed emails that matched ${rule.name}.`
            : `Here are the latest emails that matched ${rule.name}.\n${buildProcessingRunAnswer(
                matchingRuns,
                ""
              )}`,
        intent: route.intent,
        suggestions: ["Recent actions", "Rules by profile", "Workspace summary"],
        context: {
          ...nextContext,
          activeRuleId: rule.id,
          activeRuleName: rule.name
        },
        references: createReferences(
          [ruleReference(rule)],
          matchingRuns.slice(0, 6).map((run) => ({
            kind: "processing_run",
            id: run.id,
            label: run.emailSubject ?? run.id
          }))
        )
      };
    }

    case "RECENT_ACTIONS": {
      const normalizedMessage = normalize(request.message);
      const actionTypes: ActionType[] | undefined = hasDraftWords(normalizedMessage)
        ? ["CREATE_DRAFT", "REPLY", "REPLY_ALL", "FORWARD"]
        : hasLabelWords(normalizedMessage)
          ? ["APPLY_LABEL", "REMOVE_LABEL"]
          : undefined;
      const targetProfiles = findProfilesForRoute(route, catalog.profiles, request.context);
      const actions = await getRecentActions(workspaceId, {
        limit: 8,
        actionTypes,
        profileEmails: targetProfiles.map((profile) => profile.emailAddress)
      });

      return {
        answer:
          actions.length === 0
            ? "I couldn't find recent action history for that request."
            : `Here are the most recent actions.\n${actions
                .map((action) => {
                  const subject = action.processingRun.emailMessage.subject ?? "Untitled email";
                  return `- ${action.actionType.replaceAll("_", " ").toLowerCase()} on ${subject} (${action.processingRun.emailProfile.emailAddress}) is ${action.status.toLowerCase()}.`;
                })
                .join("\n")}`,
        intent: route.intent,
        suggestions: ["Latest email data", "Rules by profile", "Workspace summary"],
        context: {
          ...nextContext,
          activeProfileEmail:
            targetProfiles[0]?.emailAddress.toLowerCase() ?? nextContext.activeProfileEmail
        },
        references: actions.slice(0, 8).map((action) => ({
          kind: "processing_run",
          id: action.processingRunId,
          label: action.processingRun.emailMessage.subject ?? action.processingRunId
        }))
      };
    }

    case "DOCUMENT_SEARCH": {
      const rule = findMatchingRules(catalog.rules, route.ruleQuery)[0];
      const query =
        route.documentQuery ??
        (rule ? `${rule.name} ${rule.naturalLanguage}`.slice(0, 160) : undefined);

      if (!query) {
        throw new AppError("Please tell me what you want me to search for in the documents.", 400);
      }

      const results = await getDocumentSearchResults(workspaceId, query, 5);

      return {
        answer:
          results.items.length === 0
            ? `I couldn't find any document hits for "${query}".`
            : `I found ${results.items.length} document hit${results.items.length === 1 ? "" : "s"} for "${query}".\n${results.items
                .map((item) => `- ${item.title}: ${item.excerpt.slice(0, 180)}${item.excerpt.length > 180 ? "..." : ""}`)
                .join("\n")}`,
        intent: route.intent,
        suggestions: ["Workspace summary", "Rules by profile", "Recent activity"],
        context: {
          ...nextContext,
          activeRuleId: rule?.id ?? nextContext.activeRuleId,
          activeRuleName: rule?.name ?? nextContext.activeRuleName
        },
        references: results.items.map((item) => ({
          kind: "document",
          id: item.documentId,
          label: item.title
        }))
      };
    }

    case "RECENT_ACTIVITY": {
      const [runs, audit] = await Promise.all([
        getRecentProcessingRuns(workspaceId, { limit: 4 }),
        getRecentAuditActivity(workspaceId, 4)
      ]);
      const runLines =
        runs.length > 0
          ? runs.map((run) => `- ${run.emailSubject ?? "Untitled email"}: ${run.status.toLowerCase()} on ${formatDate(run.createdAt)}`)
          : ["- No recent processing runs."];
      const auditLines =
        audit.items.length > 0
          ? audit.items.map((event) => `- ${event.entityType} ${event.eventType.toLowerCase()} on ${formatDate(event.createdAt)}`)
          : ["- No recent audit events."];

      return {
        answer: `Recent processing:\n${runLines.join("\n")}\n\nRecent audit activity:\n${auditLines.join("\n")}`,
        intent: route.intent,
        suggestions: ["Latest email data", "Recent actions", "Workspace summary"],
        context: nextContext,
        references: createReferences(
          runs.map((run) => ({
            kind: "processing_run",
            id: run.id,
            label: run.emailSubject ?? run.id
          })),
          audit.items.map((event) => ({
            kind: "workspace",
            id: event.id,
            label: `${event.entityType}:${event.eventType}`
          }))
        )
      };
    }

    case "WORKSPACE_SUMMARY": {
      const summary = await getWorkspaceSummary(workspaceId);
      const missing = resolveMissingSetup(summary);
      const latestRunText = summary.latestRun
        ? `Latest processing: ${summary.latestRun.emailSubject ?? "Untitled email"} matched ${summary.latestRun.matchedRuleName ?? "no rule"} on ${formatDate(summary.latestRun.createdAt)}.`
        : "No processing runs have completed yet.";

      return {
        answer: [
          `${summary.workspace.name} is on the ${summary.workspace.plan} plan.`,
          `Admins: ${summary.adminEmails.length > 0 ? summary.adminEmails.join(", ") : session.email}.`,
          `Connected profiles: ${summary.profiles.length}. Saved rules: ${summary.rules.length}. Uploaded documents: ${summary.documentsCount}. Processing runs: ${summary.processingRunsCount}.`,
          `AI policy: auto-execute ${summary.aiPolicy.autoExecute ? "enabled" : "disabled"}, auto-send ${summary.aiPolicy.allowAutoSend ? "enabled" : "disabled"}.`,
          latestRunText,
          missing.length > 0 ? `Still missing: ${missing.join(", ")}.` : "The main workspace pieces are in place."
        ].join("\n"),
        intent: route.intent,
        suggestions: ["Connected accounts", "Rules by profile", "Recent activity"],
        context: nextContext,
        references: createReferences(
          [
            {
              kind: "workspace",
              id: summary.workspace.id,
              label: summary.workspace.name
            }
          ],
          summary.profiles.slice(0, 4).map(profileReference),
          summary.rules.slice(0, 4).map(ruleReference)
        )
      };
    }

    case "CAPABILITIES": {
      const summary = await getWorkspaceSummary(workspaceId);

      return {
        answer: [
          `In this workspace, Supreme AI currently has ${summary.profiles.length} connected profile${summary.profiles.length === 1 ? "" : "s"}, ${summary.rules.length} saved rule${summary.rules.length === 1 ? "" : "s"}, ${summary.documentsCount} uploaded document${summary.documentsCount === 1 ? "" : "s"}, and ${summary.processingRunsCount} processing run${summary.processingRunsCount === 1 ? "" : "s"}.`,
          "It can work with connected email accounts, evaluate natural-language rules, process email data, keep action and processing history, and use uploaded document knowledge when available.",
          summary.latestRun
            ? `Most recent processed email: ${summary.latestRun.emailSubject ?? "Untitled email"} on ${formatDate(summary.latestRun.createdAt)}.`
            : "There is no completed processing history yet."
        ].join("\n"),
        intent: route.intent,
        suggestions: ["Workspace summary", "Connected accounts", "Recent activity"],
        context: nextContext,
        references: createReferences(
          summary.profiles.slice(0, 4).map(profileReference),
          summary.rules.slice(0, 4).map(ruleReference)
        )
      };
    }

    case "MISSING_SETUP": {
      const summary = await getWorkspaceSummary(workspaceId);
      const missing = resolveMissingSetup(summary);

      return {
        answer:
          missing.length === 0
            ? "I don't see any obvious missing setup in this workspace. The core pieces are present."
            : `Right now this workspace is still missing ${missing.join(", ")}.`,
        intent: route.intent,
        suggestions: ["Workspace summary", "Connected accounts", "Rules by profile"],
        context: nextContext,
        references: [
          {
            kind: "workspace",
            id: summary.workspace.id,
            label: summary.workspace.name
          }
        ]
      };
    }

    case "UNKNOWN":
    default: {
      return {
        answer:
          "I can help with connected accounts, rules by profile, recent email data, recent actions, workspace setup, and document knowledge. Try one of the quick prompts below or ask about a specific profile or rule.",
        intent: "UNKNOWN",
        suggestions: [
          "Show rules for backupandrej7@gmail.com",
          "Which accounts are connected?",
          "What email data was extracted today?",
          "Summarize the workspace"
        ],
        context: nextContext,
        references: []
      };
    }
  }
}

function hasDraftWords(message: string) {
  return message.includes("draft") || message.includes("reply") || message.includes("forward");
}

function hasLabelWords(message: string) {
  return message.includes("label") || message.includes("labeled") || message.includes("labelled");
}
