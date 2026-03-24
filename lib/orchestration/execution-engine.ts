import { prisma } from "@/lib/db";
import { logger } from "@/lib/audit/audit-logger";
import { toPrismaJson } from "@/lib/db/json";
import {
  applyGmailLabelForProfile,
  archiveGmailMessageForProfile,
  createGmailDraftForProfile,
  removeGmailLabelForProfile,
  sendGmailMessageForProfile,
  updateGmailReadStateForProfile
} from "@/lib/email/gmail-service";
import { sha256 } from "@/lib/utils/hash";
import {
  ExecutionResultRecord,
  NormalizedEmailRecord,
  OrchestrationActionRecord
} from "@/types/orchestration";

function asRecord(value: unknown) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return {};
}

function extractEmailAddress(value?: string | null) {
  if (!value) {
    return undefined;
  }

  const match = value.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return match?.[0]?.toLowerCase();
}

function dedupeEmails(values: Array<string | undefined | null>) {
  const seen = new Set<string>();
  const output: string[] = [];

  for (const value of values) {
    if (!value) {
      continue;
    }

    const normalized = value.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) {
      continue;
    }

    seen.add(normalized);
    output.push(value.trim());
  }

  return output;
}

function computeActionKey(action: OrchestrationActionRecord) {
  return sha256(
    JSON.stringify({
      type: action.type,
      params: action.params
    })
  );
}

function readActionRegistry(metadata: unknown) {
  return asRecord(asRecord(metadata).executedActions);
}

function isSeededEmailMessage(email: Awaited<ReturnType<typeof loadEmailForAction>>) {
  return asRecord(email?.metadata).seeded === true;
}

async function loadEmailForAction(input: {
  workspaceId: string;
  emailMessageId: string;
}) {
  return prisma.emailMessage.findFirst({
    where: {
      workspaceId: input.workspaceId,
      id: input.emailMessageId
    },
    include: {
      emailProfile: true
    }
  });
}

async function loadRecordedExecution(input: {
  workspaceId: string;
  emailMessageId: string;
  actionKey: string;
}) {
  const email = await prisma.emailMessage.findFirst({
    where: {
      workspaceId: input.workspaceId,
      id: input.emailMessageId
    },
    select: {
      metadata: true
    }
  });

  return asRecord(readActionRegistry(email?.metadata)[input.actionKey]);
}

async function persistRecordedExecution(input: {
  workspaceId: string;
  emailMessageId: string;
  actionKey: string;
  actionType: string;
  result: ExecutionResultRecord;
}) {
  const email = await prisma.emailMessage.findFirst({
    where: {
      workspaceId: input.workspaceId,
      id: input.emailMessageId
    },
    select: {
      metadata: true
    }
  });

  const metadata = asRecord(email?.metadata);
  const executedActions = readActionRegistry(metadata);
  executedActions[input.actionKey] = {
    actionType: input.actionType,
    status: input.result.status,
    detail: input.result.detail,
    externalRef: input.result.externalRef ?? null,
    executedAt: new Date().toISOString()
  };

  await prisma.emailMessage.update({
    where: { id: input.emailMessageId },
    data: {
      metadata: toPrismaJson({
        ...metadata,
        executedActions
      })
    }
  });
}

async function applyLabelAction(input: {
  workspaceId: string;
  emailProfileId: string;
  emailMessageId: string;
  params: Record<string, unknown>;
  dryRun: boolean;
}) {
  const label = String(input.params.label ?? input.params.labelName ?? "AI/Processed");
  if (input.dryRun) {
    return {
      status: "SIMULATED" as const,
      detail: `Would apply Gmail label ${label}.`,
      externalRef: label
    };
  }

  const email = await loadEmailForAction(input);
  const currentLabels = ((email?.labels as string[] | null) ?? []).filter(Boolean);
  if (currentLabels.includes(label)) {
    return {
      status: "EXECUTED" as const,
      detail: `Skipped label ${label} because it is already present.`,
      externalRef: label
    };
  }

  let externalRef = label;
  if (email?.emailProfile.provider === "GMAIL" && !isSeededEmailMessage(email)) {
    const gmailResult = await applyGmailLabelForProfile({
      profileId: input.emailProfileId,
      workspaceId: input.workspaceId,
      messageExternalId: email.externalId,
      labelName: label
    });
    externalRef = gmailResult.labelId;
  }

  await prisma.emailMessage.update({
    where: { id: input.emailMessageId },
    data: {
      labels: [...currentLabels, label]
    }
  });

  return {
    status: "EXECUTED" as const,
    detail: `Applied Gmail label ${label}.`,
    externalRef
  };
}

async function composeOutboundAction(input: {
  workspaceId: string;
  emailProfileId: string;
  emailMessageId: string;
  email: NormalizedEmailRecord;
  params: Record<string, unknown>;
  dryRun: boolean;
  sendNow: boolean;
}) {
  const draftPayload = asRecord(input.params.draft);
  const answerPayload = asRecord(input.params.answer);
  const explicitTo = Array.isArray(input.params.to)
    ? input.params.to.map((item) => String(item))
    : typeof input.params.to === "string"
      ? [String(input.params.to)]
      : [];
  const explicitCc = Array.isArray(input.params.cc)
    ? input.params.cc.map((item) => String(item))
    : typeof input.params.cc === "string"
      ? [String(input.params.cc)]
      : [];
  const connectedEmail = extractEmailAddress(String(input.email.profileContext.connectedEmail ?? "")) ?? "";
  const senderAddress = extractEmailAddress(input.email.fromAddress) ?? input.email.fromAddress;
  const originalRecipients = dedupeEmails([...input.email.toAddresses, ...input.email.ccAddresses]).filter(
    (email) => email.toLowerCase() !== connectedEmail
  );
  const isReplyAll = input.params.replyAll === true || input.params.mode === "reply_all";
  const isForward = input.params.forward === true || input.params.mode === "forward";
  const toRecipients = dedupeEmails(
    explicitTo.length > 0
      ? explicitTo
      : isForward
        ? originalRecipients
        : isReplyAll
          ? [senderAddress, ...originalRecipients]
          : [senderAddress]
  );
  const ccRecipients = dedupeEmails(
    explicitCc.length > 0
      ? explicitCc
      : isReplyAll
        ? originalRecipients.filter((email) => email.toLowerCase() !== senderAddress.toLowerCase())
        : []
  );
  const subject = String(
    draftPayload.subject ??
      input.params.subject ??
      (isForward
        ? input.email.subject
          ? `Fwd: ${input.email.subject}`
          : "Forwarded message"
        : input.email.subject
          ? `Re: ${input.email.subject}`
          : "Draft reply prepared")
  );
  const forwardSummary = [
    "",
    "---------- Forwarded message ----------",
    input.email.subject ? `Subject: ${input.email.subject}` : undefined,
    `From: ${input.email.fromAddress}`,
    input.email.receivedAt ? `Date: ${input.email.receivedAt}` : undefined,
    dedupeEmails(input.email.toAddresses).length > 0 ? `To: ${dedupeEmails(input.email.toAddresses).join(", ")}` : undefined,
    dedupeEmails(input.email.ccAddresses).length > 0 ? `Cc: ${dedupeEmails(input.email.ccAddresses).join(", ")}` : undefined,
    "",
    input.email.bodyText
  ]
    .filter(Boolean)
    .join("\n");
  const bodyText = String(
    draftPayload.bodyText ??
      answerPayload.answer ??
      input.params.bodyText ??
      (isForward
        ? `Hello,\n\nForwarding this message for review.\n${forwardSummary}\n\nBest regards,`
        : "Hello,\n\nThank you for your email.\n\nBest regards,")
  );

  if (input.dryRun) {
    return {
      status: "SIMULATED" as const,
      detail: input.sendNow ? `Would send ${subject}.` : `Would create draft ${subject}.`,
      externalRef: subject
    };
  }

  const email = await loadEmailForAction({
    workspaceId: input.workspaceId,
    emailMessageId: input.emailMessageId
  });
  const threadId = isForward ? undefined : input.email.threadExternalId;
  const messageIdHeader =
    !isForward && typeof input.email.metadata.internetMessageId === "string"
      ? String(input.email.metadata.internetMessageId)
      : undefined;

  if (email?.emailProfile.provider === "GMAIL") {
    if (isSeededEmailMessage(email)) {
      if (!input.sendNow) {
        try {
          const draftResult = await createGmailDraftForProfile({
            profileId: input.emailProfileId,
            workspaceId: input.workspaceId,
            to: toRecipients,
            cc: ccRecipients,
            subject,
            bodyText
          });

          return {
            status: "EXECUTED" as const,
            detail: `Created Gmail draft ${subject}.`,
            externalRef: draftResult.draftId || draftResult.messageId || subject
          };
        } catch {
          // Seeded emails do not have a real thread id, so fall back to a local draft artifact if Gmail draft creation fails.
        }
      }

      return {
        status: "EXECUTED" as const,
        detail: input.sendNow
          ? `Recorded local send placeholder ${subject}.`
          : `Created local draft placeholder ${subject}.`,
        externalRef: `${input.sendNow ? "seed-send" : "seed-draft"}:${input.emailMessageId}`
      };
    }

    if (input.sendNow) {
      const sendResult = await sendGmailMessageForProfile({
        profileId: input.emailProfileId,
        workspaceId: input.workspaceId,
        to: toRecipients,
        cc: ccRecipients,
        subject,
        bodyText,
        threadId,
        inReplyTo: messageIdHeader,
        references: messageIdHeader ? [messageIdHeader] : undefined
      });

      return {
        status: "EXECUTED" as const,
        detail: `Sent Gmail message ${subject}.`,
        externalRef: sendResult.messageId || sendResult.threadId || subject
      };
    }

    const draftResult = await createGmailDraftForProfile({
      profileId: input.emailProfileId,
      workspaceId: input.workspaceId,
      to: toRecipients,
      cc: ccRecipients,
      subject,
      bodyText,
      threadId,
      inReplyTo: messageIdHeader,
      references: messageIdHeader ? [messageIdHeader] : undefined
    });

    return {
      status: "EXECUTED" as const,
      detail: `Created Gmail draft ${subject}.`,
      externalRef: draftResult.draftId || draftResult.messageId || subject
    };
  }

  return {
    status: "EXECUTED" as const,
    detail: input.sendNow
      ? `Recorded internal send placeholder ${subject}.`
      : `Created internal draft placeholder ${subject}.`,
    externalRef: `${input.sendNow ? "sent" : "draft"}:${input.emailMessageId}`
  };
}

async function removeLabelAction(input: {
  workspaceId: string;
  emailProfileId: string;
  emailMessageId: string;
  params: Record<string, unknown>;
  dryRun: boolean;
}) {
  const label = String(input.params.label ?? input.params.labelName ?? "AI/Processed");
  if (input.dryRun) {
    return {
      status: "SIMULATED" as const,
      detail: `Would remove Gmail label ${label}.`,
      externalRef: label
    };
  }

  const email = await loadEmailForAction(input);
  const currentLabels = ((email?.labels as string[] | null) ?? []).filter(Boolean);
  if (!currentLabels.includes(label)) {
    return {
      status: "EXECUTED" as const,
      detail: `Skipped label removal because ${label} is not present.`,
      externalRef: label
    };
  }

  let externalRef = label;
  if (email?.emailProfile.provider === "GMAIL" && !isSeededEmailMessage(email)) {
    const gmailResult = await removeGmailLabelForProfile({
      profileId: input.emailProfileId,
      workspaceId: input.workspaceId,
      messageExternalId: email.externalId,
      labelName: label
    });
    externalRef = gmailResult.labelId;
  }

  await prisma.emailMessage.update({
    where: { id: input.emailMessageId },
    data: {
      labels: currentLabels.filter((item) => item !== label)
    }
  });

  return {
    status: "EXECUTED" as const,
    detail: `Removed Gmail label ${label}.`,
    externalRef
  };
}

async function updateReadStateAction(input: {
  workspaceId: string;
  emailProfileId: string;
  emailMessageId: string;
  unread: boolean;
  dryRun: boolean;
}) {
  if (input.dryRun) {
    return {
      status: "SIMULATED" as const,
      detail: `Would mark message as ${input.unread ? "unread" : "read"}.`,
      externalRef: input.unread ? "UNREAD" : "READ"
    };
  }

  const email = await loadEmailForAction(input);
  const currentLabels = ((email?.labels as string[] | null) ?? []).filter(Boolean);
  const alreadyUnread = currentLabels.includes("UNREAD");
  if (alreadyUnread === input.unread) {
    return {
      status: "EXECUTED" as const,
      detail: `Skipped read-state update because the message is already marked ${input.unread ? "unread" : "read"}.`,
      externalRef: input.unread ? "UNREAD" : "READ"
    };
  }

  if (email?.emailProfile.provider === "GMAIL" && !isSeededEmailMessage(email)) {
    await updateGmailReadStateForProfile({
      profileId: input.emailProfileId,
      workspaceId: input.workspaceId,
      messageExternalId: email.externalId,
      unread: input.unread
    });
  }

  await prisma.emailMessage.update({
    where: { id: input.emailMessageId },
    data: {
      labels: input.unread ? [...currentLabels, "UNREAD"] : currentLabels.filter((label) => label !== "UNREAD")
    }
  });

  return {
    status: "EXECUTED" as const,
    detail: `Marked message as ${input.unread ? "unread" : "read"}.`,
    externalRef: input.unread ? "UNREAD" : "READ"
  };
}

async function archiveAction(input: {
  workspaceId: string;
  emailProfileId: string;
  emailMessageId: string;
  dryRun: boolean;
}) {
  if (input.dryRun) {
    return {
      status: "SIMULATED" as const,
      detail: "Would archive the Gmail message.",
      externalRef: "INBOX"
    };
  }

  const email = await loadEmailForAction(input);
  const currentLabels = ((email?.labels as string[] | null) ?? []).filter(Boolean);
  if (!currentLabels.includes("INBOX")) {
    return {
      status: "EXECUTED" as const,
      detail: "Skipped archive because the message is already out of Inbox.",
      externalRef: "archived"
    };
  }

  let externalRef = "archived";
  if (email?.emailProfile.provider === "GMAIL" && !isSeededEmailMessage(email)) {
    const result = await archiveGmailMessageForProfile({
      profileId: input.emailProfileId,
      workspaceId: input.workspaceId,
      messageExternalId: email.externalId
    });
    externalRef = "destination" in result ? String(result.destination ?? "archived") : "archived";
  }

  await prisma.emailMessage.update({
    where: { id: input.emailMessageId },
    data: {
      labels: currentLabels.filter((label) => label !== "INBOX")
    }
  });

  return {
    status: "EXECUTED" as const,
    detail: "Archived the Gmail message.",
    externalRef
  };
}

async function createInternalTask(input: {
  params: Record<string, unknown>;
  dryRun: boolean;
}) {
  const title = String(input.params.title ?? input.params.queue ?? "Internal follow-up");
  return {
    status: input.dryRun ? ("SIMULATED" as const) : ("EXECUTED" as const),
    detail: input.dryRun ? `Would create task ${title}.` : `Created task placeholder ${title}.`,
    externalRef: title
  };
}

async function executeSingleAction(input: {
  workspaceId: string;
  email: NormalizedEmailRecord;
  action: OrchestrationActionRecord;
  dryRun: boolean;
}) {
  if (input.action.type === "APPLY_LABEL") {
    return applyLabelAction({
      workspaceId: input.workspaceId,
      emailProfileId: input.email.emailProfileId,
      emailMessageId: input.email.emailMessageId,
      params: input.action.params,
      dryRun: input.dryRun
    });
  }

  if (input.action.type === "REMOVE_LABEL") {
    return removeLabelAction({
      workspaceId: input.workspaceId,
      emailProfileId: input.email.emailProfileId,
      emailMessageId: input.email.emailMessageId,
      params: input.action.params,
      dryRun: input.dryRun
    });
  }

  if (input.action.type === "MARK_READ" || input.action.type === "MARK_UNREAD") {
    return updateReadStateAction({
      workspaceId: input.workspaceId,
      emailProfileId: input.email.emailProfileId,
      emailMessageId: input.email.emailMessageId,
      unread: input.action.type === "MARK_UNREAD",
      dryRun: input.dryRun
    });
  }

  if (input.action.type === "ARCHIVE") {
    return archiveAction({
      workspaceId: input.workspaceId,
      emailProfileId: input.email.emailProfileId,
      emailMessageId: input.email.emailMessageId,
      dryRun: input.dryRun
    });
  }

  if (
    input.action.type === "CREATE_DRAFT" ||
    input.action.type === "ANSWER_WITH_KNOWLEDGE" ||
    input.action.type === "REPLY" ||
    input.action.type === "REPLY_ALL" ||
    input.action.type === "FORWARD"
  ) {
    return composeOutboundAction({
      workspaceId: input.workspaceId,
      emailProfileId: input.email.emailProfileId,
      emailMessageId: input.email.emailMessageId,
      email: input.email,
      params: {
        ...input.action.params,
        ...(input.action.type === "REPLY" ? { mode: "reply" } : {}),
        ...(input.action.type === "REPLY_ALL" ? { replyAll: true, mode: "reply_all" } : {}),
        ...(input.action.type === "FORWARD" ? { forward: true, mode: "forward" } : {})
      },
      dryRun: input.dryRun,
      sendNow:
        !input.dryRun &&
        (input.action.type === "REPLY" ||
          input.action.type === "REPLY_ALL" ||
          input.action.type === "FORWARD") &&
        input.action.executionModeSuggestion === "AUTO_EXECUTE"
    });
  }

  if (
    input.action.type === "ESCALATE" ||
    input.action.type === "CREATE_TASK" ||
    input.action.type === "NOTIFY"
  ) {
    return createInternalTask({
      params: input.action.params,
      dryRun: input.dryRun
    });
  }

  return {
    status: input.dryRun ? ("SIMULATED" as const) : ("EXECUTED" as const),
    detail: `${input.dryRun ? "Would handle" : "Handled"} ${input.action.type} through the safe executor.`
  };
}

export async function executeOrchestrationActions(input: {
  workspaceId: string;
  email: NormalizedEmailRecord;
  actions: OrchestrationActionRecord[];
  dryRun: boolean;
}): Promise<ExecutionResultRecord[]> {
  const results: ExecutionResultRecord[] = [];

  for (const action of input.actions) {
    if (action.executionModeSuggestion === "REQUIRE_APPROVAL") {
      results.push({
        actionType: action.type,
        status: "SKIPPED",
        detail: "Skipped until approval is granted."
      });
      continue;
    }

    if (
      action.evidence.length === 0 &&
      !["APPLY_LABEL", "REMOVE_LABEL", "MARK_READ", "MARK_UNREAD", "ARCHIVE", "SUMMARIZE"].includes(action.type)
    ) {
      results.push({
        actionType: action.type,
        status: "SKIPPED",
        detail: "Skipped because the action was not backed by enough evidence."
      });
      continue;
    }

    const actionKey = computeActionKey(action);
    if (!input.dryRun) {
      const recordedExecution = await loadRecordedExecution({
        workspaceId: input.workspaceId,
        emailMessageId: input.email.emailMessageId,
        actionKey
      });

      if (Object.keys(recordedExecution).length > 0) {
        results.push({
          actionType: action.type,
          status: "EXECUTED",
          detail: "Skipped duplicate execution because the action was already completed.",
          externalRef:
            typeof recordedExecution.externalRef === "string"
              ? recordedExecution.externalRef
              : undefined
        });
        continue;
      }
    }

    try {
      const result = await executeSingleAction({
        workspaceId: input.workspaceId,
        email: input.email,
        action,
        dryRun: input.dryRun
      });
      const output: ExecutionResultRecord = {
        actionType: action.type,
        ...result
      };

      logger.info(
        {
          workspaceId: input.workspaceId,
          emailMessageId: input.email.emailMessageId,
          actionType: action.type,
          status: output.status
        },
        "Orchestration action executed."
      );

      if (!input.dryRun && output.status === "EXECUTED") {
        await persistRecordedExecution({
          workspaceId: input.workspaceId,
          emailMessageId: input.email.emailMessageId,
          actionKey,
          actionType: action.type,
          result: output
        });
      }

      results.push(output);
    } catch (error) {
      logger.error(
        {
          workspaceId: input.workspaceId,
          emailMessageId: input.email.emailMessageId,
          actionType: action.type,
          err: error
        },
        "Orchestration action execution failed."
      );
      results.push({
        actionType: action.type,
        status: "FAILED",
        detail: error instanceof Error ? error.message : "Unknown execution failure."
      });
    }
  }

  return results;
}
