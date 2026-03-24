import { z } from "zod";
import { createEmailProfileSchema } from "@/lib/api/contracts";
import { env } from "@/lib/env";
import { beginGmailOAuth } from "@/lib/email/gmail-service";
import {
  createEmailProfileRecord,
  listWorkspaceEmailProfiles,
  upsertEmailProfileConnection
} from "@/lib/email/email-repository";

type CreateEmailProfileInput = z.infer<typeof createEmailProfileSchema>;

function normalizeProfileDisplayName(displayName: string | null | undefined, emailAddress: string) {
  if (!displayName) {
    return null;
  }

  const normalized = displayName.trim().toLowerCase();
  const genericPatterns = [
    "primary",
    "primary connected inbox",
    "default inbox"
  ];

  if (
    normalized === emailAddress.trim().toLowerCase() ||
    genericPatterns.includes(normalized) ||
    /^account\s+\d+$/.test(normalized)
  ) {
    return null;
  }

  return displayName;
}

export async function ensureConfiguredPrimaryEmailProfile(workspaceId: string, actorUserId: string) {
  if (!env.GMAIL_APP_EMAIL || !env.GMAIL_APP_PASSWORD) {
    return null;
  }

  return upsertEmailProfileConnection({
    workspaceId,
    createdById: actorUserId,
    provider: "GMAIL",
    emailAddress: env.GMAIL_APP_EMAIL,
    settings: {
      authType: "app_password",
      connectedEmail: env.GMAIL_APP_EMAIL,
      imapHost: env.GMAIL_IMAP_HOST,
      imapPort: env.GMAIL_IMAP_PORT
    }
  });
}

export async function listEmailProfiles(workspaceId: string, actorUserId?: string) {
  if (actorUserId) {
    await ensureConfiguredPrimaryEmailProfile(workspaceId, actorUserId);
  }

  const profiles = await listWorkspaceEmailProfiles(workspaceId);

  return profiles
    .map((profile) => ({
      ...profile,
      displayName: normalizeProfileDisplayName(profile.displayName, profile.emailAddress)
    }))
    .sort((left, right) => left.emailAddress.localeCompare(right.emailAddress));
}

export async function createEmailProfile(
  input: CreateEmailProfileInput,
  actorUserId: string
) {
  if (input.provider === "GMAIL") {
    return beginGmailOAuth({
      provider: "GMAIL",
      actorUserId,
      workspaceId: input.workspaceId,
      emailAddress: input.emailAddress,
      displayName: input.displayName
    });
  }

  const profile = await createEmailProfileRecord({
    workspaceId: input.workspaceId,
    createdById: actorUserId,
    provider: input.provider,
    emailAddress: input.emailAddress,
    displayName: input.displayName,
    settings: {
      mode: input.mode
    }
  });

  return {
    status: "created",
    profile
  };
}
