import {
  getEmailMessageForProcessing,
  updateEmailMessageProcessingState
} from "@/lib/email/email-repository";
import { runMailOrchestrator } from "@/lib/processing/orchestrator";
import { EmailProcessingJobData } from "@/lib/queue/supreme-ai-queue";

function buildStoredEmailContent(
  emailMessage: Awaited<ReturnType<typeof getEmailMessageForProcessing>>
) {
  return {
    envelope: {
      id: emailMessage.id,
      emailProfileId: emailMessage.emailProfileId,
      threadExternalId: emailMessage.threadExternalId,
      subject: emailMessage.subject ?? undefined,
      from: {
        email: emailMessage.fromAddress
      },
      to: ((emailMessage.toAddresses as string[] | null) ?? []).map((email) => ({ email })),
      cc: ((emailMessage.ccAddresses as string[] | null) ?? []).map((email) => ({ email })),
      snippet: emailMessage.snippet ?? undefined,
      receivedAt: emailMessage.receivedAt.toISOString(),
      labels: (emailMessage.labels as string[] | null) ?? []
    },
    bodyText: emailMessage.bodyText ?? undefined,
    bodyHtml: emailMessage.bodyHtml ?? undefined,
    attachments: emailMessage.attachments.map((attachment) => ({
      id: attachment.id,
      filename: attachment.filename,
      mimeType: attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
      documentId: attachment.documentId ?? undefined,
      extractedText: attachment.extractedText ?? undefined
    })),
    metadata: (emailMessage.metadata as Record<string, unknown> | null) ?? {}
  };
}

function resolveProcessingState(run: Awaited<ReturnType<typeof runMailOrchestrator>>) {
  const actions = run.decision?.actions ?? [];
  return actions.some((action) => action.requiresApproval) ? "NEEDS_APPROVAL" : "PROCESSED";
}

export async function processEmailMessageJob(job: EmailProcessingJobData) {
  await updateEmailMessageProcessingState({
    workspaceId: job.workspaceId,
    emailMessageId: job.emailMessageId,
    processingState: "PROCESSING"
  });

  try {
    const emailMessage = await getEmailMessageForProcessing({
      workspaceId: job.workspaceId,
      emailMessageId: job.emailMessageId
    });

    const result = await runMailOrchestrator({
      workspaceId: job.workspaceId,
      emailProfileId: job.emailProfileId,
      emailMessageId: job.emailMessageId,
      mode: job.mode,
      dryRun: job.dryRun,
      triggeredBy: job.triggeredBy,
      email: buildStoredEmailContent(emailMessage)
    });

    await updateEmailMessageProcessingState({
      workspaceId: job.workspaceId,
      emailMessageId: job.emailMessageId,
      processingState: resolveProcessingState(result)
    });

    return result;
  } catch (error) {
    await updateEmailMessageProcessingState({
      workspaceId: job.workspaceId,
      emailMessageId: job.emailMessageId,
      processingState: "FAILED"
    });

    throw error;
  }
}
