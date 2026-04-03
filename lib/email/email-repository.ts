import { prisma } from "@/lib/db";
import { toNullablePrismaJson } from "@/lib/db/json";
import { AppError } from "@/lib/errors";

export async function listWorkspaceEmailProfiles(workspaceId: string) {
  return prisma.emailProfile.findMany({
    where: { workspaceId },
    orderBy: { createdAt: "desc" }
  });
}

export async function listProfilesForBackgroundSync(input: {
  staleBefore: Date;
}) {
  return prisma.emailProfile.findMany({
    where: {
      provider: "GMAIL",
      status: "ACTIVE",
      OR: [
        {
          lastSyncedAt: null
        },
        {
          lastSyncedAt: {
            lt: input.staleBefore
          }
        }
      ]
    },
    orderBy: [
      {
        lastSyncedAt: "asc"
      },
      {
        createdAt: "asc"
      }
    ],
    select: {
      id: true,
      workspaceId: true,
      emailAddress: true,
      lastSyncedAt: true
    }
  });
}

export async function createEmailProfileRecord(input: {
  workspaceId: string;
  createdById: string;
  provider: "GMAIL" | "DEMO";
  emailAddress: string;
  displayName?: string;
  settings?: Record<string, unknown>;
}) {
  return prisma.emailProfile.create({
    data: {
      workspaceId: input.workspaceId,
      createdById: input.createdById,
      provider: input.provider,
      emailAddress: input.emailAddress,
      displayName: input.displayName,
      settings: toNullablePrismaJson(input.settings),
      status: "ACTIVE"
    }
  });
}

export async function upsertEmailProfileConnection(input: {
  workspaceId: string;
  createdById: string;
  provider: "GMAIL" | "DEMO";
  emailAddress: string;
  displayName?: string;
  externalAccountId?: string;
  oauthScopes?: string[];
  syncCursor?: string;
  settings?: Record<string, unknown>;
  status?: "ACTIVE" | "NEEDS_REAUTH" | "DISCONNECTED" | "ERROR";
}) {
  return prisma.emailProfile.upsert({
    where: {
      workspaceId_emailAddress: {
        workspaceId: input.workspaceId,
        emailAddress: input.emailAddress
      }
    },
    update: {
      provider: input.provider,
      displayName: input.displayName,
      externalAccountId: input.externalAccountId,
      oauthScopes: input.oauthScopes,
      syncCursor: input.syncCursor,
      settings: toNullablePrismaJson(input.settings),
      status: input.status,
      lastSyncedAt: input.syncCursor ? new Date() : undefined
    },
    create: {
      workspaceId: input.workspaceId,
      createdById: input.createdById,
      provider: input.provider,
      status: input.status ?? "ACTIVE",
      emailAddress: input.emailAddress,
      displayName: input.displayName,
      externalAccountId: input.externalAccountId,
      oauthScopes: input.oauthScopes,
      syncCursor: input.syncCursor,
      settings: toNullablePrismaJson(input.settings),
      lastSyncedAt: input.syncCursor ? new Date() : undefined
    }
  });
}

export async function getEmailProfileById(profileId: string, workspaceId: string) {
  const profile = await prisma.emailProfile.findFirst({
    where: {
      id: profileId,
      workspaceId
    }
  });

  if (!profile) {
    throw new AppError("Email profile not found.", 404);
  }

  return profile;
}

export async function updateEmailProfileSync(input: {
  profileId: string;
  workspaceId: string;
  syncCursor?: string;
  status?: "ACTIVE" | "NEEDS_REAUTH" | "DISCONNECTED" | "ERROR";
  settings?: Record<string, unknown>;
  lastSyncedAt?: Date;
}) {
  return prisma.emailProfile.update({
    where: {
      id: input.profileId
    },
    data: {
      syncCursor: input.syncCursor,
      status: input.status,
      settings: toNullablePrismaJson(input.settings),
      lastSyncedAt: input.lastSyncedAt
    }
  });
}

export async function upsertEmailMessage(input: {
  workspaceId: string;
  emailProfileId: string;
  externalId: string;
  threadExternalId: string;
  subject?: string;
  snippet?: string;
  bodyText?: string;
  bodyHtml?: string;
  fromAddress: string;
  toAddresses: string[];
  ccAddresses?: string[];
  bccAddresses?: string[];
  labels?: string[];
  metadata?: Record<string, unknown>;
  normalizedSnapshot?: Record<string, unknown>;
  receivedAt: Date;
}) {
  return prisma.emailMessage.upsert({
    where: {
      emailProfileId_externalId: {
        emailProfileId: input.emailProfileId,
        externalId: input.externalId
      }
    },
    update: {
      subject: input.subject,
      snippet: input.snippet,
      bodyText: input.bodyText,
      bodyHtml: input.bodyHtml,
      labels: input.labels,
      metadata: toNullablePrismaJson(input.metadata),
      normalizedSnapshot: toNullablePrismaJson(input.normalizedSnapshot),
      receivedAt: input.receivedAt
    },
    create: {
      workspaceId: input.workspaceId,
      emailProfileId: input.emailProfileId,
      externalId: input.externalId,
      threadExternalId: input.threadExternalId,
      subject: input.subject,
      snippet: input.snippet,
      bodyText: input.bodyText,
      bodyHtml: input.bodyHtml,
      fromAddress: input.fromAddress,
      toAddresses: input.toAddresses,
      ccAddresses: input.ccAddresses,
      bccAddresses: input.bccAddresses,
      labels: input.labels,
      metadata: toNullablePrismaJson(input.metadata),
      normalizedSnapshot: toNullablePrismaJson(input.normalizedSnapshot),
      receivedAt: input.receivedAt
    }
  });
}

export async function replaceEmailAttachments(input: {
  emailMessageId: string;
  attachments: Array<{
    filename: string;
    mimeType: string;
    sizeBytes: number;
    externalId?: string;
    checksum?: string;
    extractedText?: string;
    metadata?: Record<string, unknown>;
  }>;
}) {
  return prisma.$transaction(async (tx) => {
    await tx.emailAttachment.deleteMany({
      where: {
        emailMessageId: input.emailMessageId
      }
    });

    if (input.attachments.length === 0) {
      return [];
    }

    await tx.emailAttachment.createMany({
      data: input.attachments.map((attachment) => ({
        emailMessageId: input.emailMessageId,
        filename: attachment.filename,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
        externalId: attachment.externalId,
        checksum: attachment.checksum,
        extractedText: attachment.extractedText,
        metadata: toNullablePrismaJson(attachment.metadata)
      }))
    });

    return tx.emailAttachment.findMany({
      where: {
        emailMessageId: input.emailMessageId
      }
    });
  });
}

export async function getEmailMessageForProcessing(input: {
  workspaceId: string;
  emailMessageId: string;
}) {
  const email = await prisma.emailMessage.findFirst({
    where: {
      id: input.emailMessageId,
      workspaceId: input.workspaceId
    },
    include: {
      attachments: true,
      emailProfile: true
    }
  });

  if (!email) {
    throw new AppError("Email message not found.", 404);
  }

  return email;
}

export async function getStoredEmailMessageForSync(input: {
  emailProfileId: string;
  externalId: string;
}) {
  return prisma.emailMessage.findUnique({
    where: {
      emailProfileId_externalId: {
        emailProfileId: input.emailProfileId,
        externalId: input.externalId
      }
    },
    include: {
      attachments: {
        orderBy: [
          {
            filename: "asc"
          },
          {
            externalId: "asc"
          },
          {
            createdAt: "asc"
          }
        ]
      }
    }
  });
}

export async function listEmailMessagesForProfile(input: {
  workspaceId: string;
  emailProfileId: string;
  limit?: number;
}) {
  return prisma.emailMessage.findMany({
    where: {
      workspaceId: input.workspaceId,
      emailProfileId: input.emailProfileId
    },
    select: {
      id: true
    },
    orderBy: [{ receivedAt: "desc" }, { createdAt: "desc" }],
    take: input.limit ?? 20
  });
}

export async function updateEmailMessageProcessingState(input: {
  workspaceId: string;
  emailMessageId: string;
  processingState: "NEW" | "QUEUED" | "PROCESSING" | "PROCESSED" | "NEEDS_APPROVAL" | "FAILED";
}) {
  return prisma.emailMessage.updateMany({
    where: {
      id: input.emailMessageId,
      workspaceId: input.workspaceId
    },
    data: {
      processingState: input.processingState
    }
  });
}
