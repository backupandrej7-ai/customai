import { z } from "zod";
import { createRuleSchema, simulateRuleSchema } from "@/lib/api/contracts";
import { AppError } from "@/lib/errors";
import { prisma } from "@/lib/db";
import { structuredRuleJsonSchema } from "@/lib/rules/json-schema";
import {
  listEmailMessagesForProfile,
  updateEmailMessageProcessingState
} from "@/lib/email/email-repository";
import {
  enqueueEmailProcessingJob,
  isRedisAvailable
} from "@/lib/queue/supreme-ai-queue";
import { processEmailMessageJob } from "@/lib/processing/email-processing-job";
import {
  createRuleWithParsedRule,
  getRuleById,
  listWorkspaceRules,
  deleteRuleById
} from "@/lib/rules/rule-repository";
import { getEffectiveRuleMode } from "@/lib/rules/rule-mode";
import { StructuredRule } from "@/lib/rules/schema";
import { parseNaturalLanguageRule } from "@/lib/rules/rule-parser-service";
import { evaluateRuleMatch } from "@/lib/rules/rule-matcher";
import { EmailContentRecord } from "@/types/domain";
import { understandEmail } from "@/lib/processing/email-understanding-service";
import { parseAttachmentForSimulation } from "@/lib/documents/document-service";
import { uniqueStrings } from "@/lib/utils/text";
import { asRecord } from "@/lib/utils/json";

type CreateRuleInput = z.infer<typeof createRuleSchema>;
type SimulateRuleInput = z.infer<typeof simulateRuleSchema>;

async function reprocessRecentEmailsForRule(input: {
  workspaceId: string;
  emailProfileIds: string[];
}) {
  const uniqueProfileIds = uniqueStrings(input.emailProfileIds);
  if (uniqueProfileIds.length === 0) {
    return {
      profileCount: 0,
      emailCount: 0
    };
  }

  const redisAvailable = await isRedisAvailable();
  let emailCount = 0;

  for (const emailProfileId of uniqueProfileIds) {
    const emails = await listEmailMessagesForProfile({
      workspaceId: input.workspaceId,
      emailProfileId,
      limit: 25
    });

    for (const email of emails) {
      emailCount += 1;
      await updateEmailMessageProcessingState({
        workspaceId: input.workspaceId,
        emailMessageId: email.id,
        processingState: "QUEUED"
      });

      if (redisAvailable) {
        await enqueueEmailProcessingJob({
          workspaceId: input.workspaceId,
          emailProfileId,
          emailMessageId: email.id,
          mode: "LIVE",
          dryRun: false,
          triggeredBy: "USER"
        });
      } else {
        await processEmailMessageJob({
          workspaceId: input.workspaceId,
          emailProfileId,
          emailMessageId: email.id,
          mode: "LIVE",
          dryRun: false,
          triggeredBy: "USER"
        });
      }
    }
  }

  return {
    profileCount: uniqueProfileIds.length,
    emailCount
  };
}

function extractRuleLabels(rule: Awaited<ReturnType<typeof listWorkspaceRules>>[number]) {
  const parsedRule = asRecord(rule.parsedRule?.parsedRule);
  const actionsValue = parsedRule.actions;
  if (!Array.isArray(actionsValue)) {
    return [];
  }

  return actionsValue.flatMap((actionValue) => {
    const action = asRecord(actionValue);
    const config = asRecord(action.config);
    const label = typeof config.label === "string" ? config.label.trim() : "";

    if (
      (action.type === "APPLY_LABEL" || action.type === "REMOVE_LABEL") &&
      label
    ) {
      return [label];
    }

    return [];
  });
}

export async function getRuleParsingContext(workspaceId: string) {
  const rules = await listWorkspaceRules(workspaceId);
  const knownLabels = uniqueStrings(rules.flatMap(extractRuleLabels));
  const recentRuleExamples = rules
    .slice(0, 5)
    .map((rule) => `- ${rule.name}: ${rule.naturalLanguage}`)
    .join("\n");

  const workspaceContext = [
    knownLabels.length > 0 ? `Existing workspace labels: ${knownLabels.join(", ")}.` : null,
    recentRuleExamples ? `Existing rule examples:\n${recentRuleExamples}` : null,
    "Reuse existing labels when the admin clearly refers to them. If the rule is ambiguous, prefer warnings and approval over inventing structure."
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    knownLabels,
    workspaceContext
  };
}

export async function listRules(workspaceId: string) {
  const rules = await listWorkspaceRules(workspaceId);
  const profileIds = uniqueStrings(
    rules.flatMap((rule) => {
      const parsedRule = asRecord(rule.parsedRule?.parsedRule);
      const trigger = asRecord(parsedRule.trigger);
      return Array.isArray(trigger.emailProfileIds)
        ? trigger.emailProfileIds.map((value) => String(value))
        : [];
    })
  );
  const profiles =
    profileIds.length > 0
      ? await listWorkspaceRulesProfileEmails(profileIds)
      : new Map<string, string>();

  return rules.map((rule) => ({
    id: rule.id,
    workspaceId: rule.workspaceId,
    name: rule.name,
    naturalLanguage: rule.naturalLanguage,
    status: rule.status,
    priority: rule.priority,
    mode: getEffectiveRuleMode({
      mode: rule.mode,
      status: rule.status,
      parsedRule: (rule.parsedRule?.parsedRule as StructuredRule | null) ?? null
    }),
    riskLevel: rule.riskLevel,
    approvalRequired: rule.approvalRequired,
    createdAt: rule.createdAt.toISOString(),
    updatedAt: rule.updatedAt.toISOString(),
    ambiguityWarnings: (rule.ambiguityWarnings as string[] | null) ?? [],
    warnings: (rule.parsedRule?.warnings as string[] | null) ?? [],
    parsedRuleReady: Boolean(rule.parsedRule),
    parsedRule: rule.parsedRule?.parsedRule ?? null,
    linkedProfileIds: (() => {
      const parsedRule = asRecord(rule.parsedRule?.parsedRule);
      const trigger = asRecord(parsedRule.trigger);
      if (!Array.isArray(trigger.emailProfileIds)) {
        return [];
      }

      return trigger.emailProfileIds.map((value) => String(value));
    })(),
    linkedProfileEmails: (() => {
      const parsedRule = asRecord(rule.parsedRule?.parsedRule);
      const trigger = asRecord(parsedRule.trigger);
      if (!Array.isArray(trigger.emailProfileIds)) {
        return [];
      }

      return trigger.emailProfileIds
        .map((value) => profiles.get(String(value)))
        .filter((value): value is string => Boolean(value));
    })(),
    validationStatus: rule.parsedRule?.validationStatus ?? "INVALID"
  }));
}

export async function createRule(input: CreateRuleInput, actorUserId: string) {
  const parsingContext = await getRuleParsingContext(input.workspaceId);
  const parsed = await parseNaturalLanguageRule({
    workspaceId: input.workspaceId,
    naturalLanguage: input.naturalLanguage,
    knownLabels: parsingContext.knownLabels,
    workspaceContext: parsingContext.workspaceContext
  });
  const structuredRule = input.emailProfileId
    ? {
        ...parsed.structuredRule,
        trigger: {
          ...parsed.structuredRule.trigger,
          emailProfileIds: uniqueStrings([
            ...parsed.structuredRule.trigger.emailProfileIds,
            input.emailProfileId
          ])
        }
      }
    : parsed.structuredRule;

  const record = await createRuleWithParsedRule({
    workspaceId: input.workspaceId,
    createdById: actorUserId,
    name: input.name,
    naturalLanguage: input.naturalLanguage,
    mode: input.mode,
    priority: input.priority,
    structuredRule,
    validationStatus: parsed.validationStatus,
    warnings: parsed.warnings,
    riskLevel: structuredRule.riskLevel,
    approvalRequired: structuredRule.approvalRequired,
    ambiguityWarnings: parsed.ambiguityWarnings
  });
  const reprocessed = await reprocessRecentEmailsForRule({
    workspaceId: input.workspaceId,
    emailProfileIds: structuredRule.trigger.emailProfileIds
  });

  return {
    ...record,
    parsedRuleSchema: structuredRuleJsonSchema,
    reprocessed
  };
}

async function listWorkspaceRulesProfileEmails(profileIds: string[]) {
  const profiles = await prisma.emailProfile.findMany({
    where: {
      id: {
        in: profileIds
      }
    },
    select: {
      id: true,
      emailAddress: true
    }
  });

  return new Map(profiles.map((profile) => [profile.id, profile.emailAddress]));
}

async function buildSimulationEmail(input: SimulateRuleInput): Promise<EmailContentRecord> {
  const attachments = await Promise.all(
    input.sampleEmail.attachments.map(async (attachment, index) => {
      const parsed = await parseAttachmentForSimulation(attachment).catch(() => ({
        text: attachment.extractedText ?? "",
        extractedFacts: {}
      }));

      return {
        id: `sim-attachment-${index + 1}`,
        filename: attachment.filename,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.contentBase64
          ? Buffer.from(attachment.contentBase64, "base64").byteLength
          : parsed.text.length,
        documentId: undefined,
        extractedText: parsed.text
      };
    })
  );

  return {
    envelope: {
      id: input.emailMessageId ?? "simulated-email",
      emailProfileId: "simulation-profile",
      threadExternalId: "simulation-thread",
      subject: input.sampleEmail.subject,
      from: {
        email: input.sampleEmail.from
      },
      to: input.sampleEmail.to.map((email) => ({ email })),
      snippet: input.sampleEmail.bodyText.slice(0, 120),
      receivedAt: new Date().toISOString(),
      labels: input.sampleEmail.labels
    },
    bodyText: input.sampleEmail.bodyText,
    bodyHtml: input.sampleEmail.bodyHtml,
    attachments,
    metadata: input.sampleEmail.metadata
  };
}

export async function simulateRule(ruleId: string, input: SimulateRuleInput) {
  const email = await buildSimulationEmail(input);
  const understanding = await understandEmail(input.workspaceId, email);
  const storedRule = await getRuleById(ruleId, input.workspaceId);
  const structuredRule = storedRule.parsedRule?.parsedRule as StructuredRule | undefined;

  if (!structuredRule) {
    throw new AppError("Selected rule does not have a parsed structured rule.", 400);
  }

  const evaluation = evaluateRuleMatch({
    rule: structuredRule,
    email,
    facts: understanding.facts,
    ruleId
  });

  return {
    ruleId,
    workspaceId: input.workspaceId,
    simulated: true,
    matched: evaluation.ruleMatched,
    evaluation,
    parsedRule: structuredRule,
    warnings: storedRule.parsedRule?.warnings ?? [],
    ambiguityWarnings: storedRule.ambiguityWarnings ?? [],
    intent: understanding.intent,
    facts: understanding.facts
  };
}

export async function deleteRule(ruleId: string, workspaceId: string) {
  const result = await deleteRuleById(ruleId, workspaceId);
  return result;
}
