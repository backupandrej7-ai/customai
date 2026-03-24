import { z } from "zod";
import { simulateProcessingSchema } from "@/lib/api/contracts";
import { AppError } from "@/lib/errors";
import { ProcessingRunRecord } from "@/types/domain";
import { runMailOrchestrator } from "@/lib/processing/orchestrator";
import { parseAttachmentForSimulation } from "@/lib/documents/document-service";
import { getEmailMessageForProcessing } from "@/lib/email/email-repository";

type SimulateProcessingInput = z.infer<typeof simulateProcessingSchema>;

async function buildEmailForSimulation(input: SimulateProcessingInput) {
  if (input.sampleEmail) {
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
      emailProfileId: "simulation-profile",
      emailMessageId: input.emailMessageId ?? "simulated-email",
      email: {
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
      }
    };
  }

  if (!input.emailMessageId) {
    throw new AppError("Either emailMessageId or sampleEmail must be provided.", 400);
  }

  const emailMessage = await getEmailMessageForProcessing({
    workspaceId: input.workspaceId,
    emailMessageId: input.emailMessageId
  });

  return {
    emailProfileId: emailMessage.emailProfileId,
    emailMessageId: emailMessage.id,
    email: {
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
    }
  };
}

export async function simulateProcessingRun(
  input: SimulateProcessingInput
): Promise<ProcessingRunRecord> {
  const emailPayload = await buildEmailForSimulation(input);

  return runMailOrchestrator({
    workspaceId: input.workspaceId,
    emailProfileId: emailPayload.emailProfileId,
    emailMessageId: emailPayload.emailMessageId,
    mode: "SIMULATION",
    email: emailPayload.email,
    ruleOverride: input.ruleOverride,
    dryRun: input.dryRun
  });
}
