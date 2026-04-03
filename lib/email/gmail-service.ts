import path from "path";
import { EmailProvider } from "@prisma/client";
import { ImapFlow } from "imapflow";
import { google, gmail_v1 } from "googleapis";
import { createEmailOAuthState, consumeEmailOAuthState } from "@/lib/auth/oauth-state";
import { logger } from "@/lib/audit/audit-logger";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { analyzeDocumentBuffer } from "@/lib/documents/document-intelligence-service";
import {
  getStoredEmailMessageForSync,
  getEmailProfileById,
  replaceEmailAttachments,
  updateEmailMessageProcessingState,
  updateEmailProfileSync,
  upsertEmailMessage,
  upsertEmailProfileConnection
} from "@/lib/email/email-repository";
import {
  enqueueEmailProcessingJob,
  isRedisAvailable
} from "@/lib/queue/supreme-ai-queue";
import { processEmailMessageJob } from "@/lib/processing/email-processing-job";
import { sha256 } from "@/lib/utils/hash";
import { normalizeWhitespace } from "@/lib/utils/text";
import { supportedMimeTypes } from "@/lib/documents/file-policy";

export interface GmailConnectionIntent {
  provider: "GMAIL";
  actorUserId: string;
  workspaceId: string;
  emailAddress: string;
  displayName?: string;
}

export interface NormalizedGmailAttachment {
  externalId?: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentBytes?: Buffer;
  extractedText?: string;
  metadata?: Record<string, unknown>;
}

export interface NormalizedGmailMessage {
  externalId: string;
  threadExternalId: string;
  internetMessageId?: string;
  subject?: string;
  snippet?: string;
  bodyText?: string;
  bodyHtml?: string;
  fromAddress: string;
  toAddresses: string[];
  ccAddresses: string[];
  labelIds: string[];
  receivedAt: Date;
  attachments: NormalizedGmailAttachment[];
}

interface GmailTokenSettings {
  accessToken?: string;
  refreshToken?: string;
  expiryDate?: number;
  tokenType?: string;
  scope?: string;
}

interface AppPasswordConfig {
  emailAddress: string;
  password: string;
  host: string;
  port: number;
}

export const gmailLeastPrivilegeScopes = [
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.compose"
] as const;

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function parseRawEmailMessage(source: Buffer) {
  const { simpleParser } = await import("mailparser");
  return simpleParser(source);
}

function decodeBase64Url(input?: string | null) {
  if (!input) {
    return "";
  }

  return Buffer.from(input.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

function decodeBase64UrlBuffer(input?: string | null) {
  if (!input) {
    return Buffer.alloc(0);
  }

  return Buffer.from(input.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

function flattenParts(
  part: gmail_v1.Schema$MessagePart | undefined
): gmail_v1.Schema$MessagePart[] {
  if (!part) {
    return [];
  }

  return [part, ...(part.parts?.flatMap((child) => flattenParts(child)) ?? [])];
}

function extractMessageBody(payload: gmail_v1.Schema$MessagePart | undefined) {
  const parts = flattenParts(payload);
  const htmlPart = parts.find((part) => part.mimeType === "text/html");
  const textPart = parts.find((part) => part.mimeType === "text/plain");

  return {
    bodyText: normalizeWhitespace(
      decodeBase64Url(textPart?.body?.data ?? payload?.body?.data ?? null)
    ),
    bodyHtml: decodeBase64Url(htmlPart?.body?.data ?? null)
  };
}

function getHeaderValue(
  payload: gmail_v1.Schema$MessagePart | undefined,
  name: string
) {
  return payload?.headers?.find((header) => header.name?.toLowerCase() === name.toLowerCase())
    ?.value;
}

function parseAddressHeader(value?: string | null) {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeAttachmentMimeType(filename: string, mimeType?: string | null) {
  if (mimeType) {
    return mimeType;
  }

  const extension = path.extname(filename).toLowerCase();
  switch (extension) {
    case ".pdf":
      return "application/pdf";
    case ".docx":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case ".xlsx":
      return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    case ".csv":
      return "text/csv";
    case ".txt":
      return "text/plain";
    default:
      return "application/octet-stream";
  }
}

function readSettingsRecord(settings: unknown) {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    return {} as Record<string, unknown>;
  }

  return settings as Record<string, unknown>;
}

function getAppPasswordConfig(emailAddress?: string | null): AppPasswordConfig | null {
  if (!env.GMAIL_APP_EMAIL || !env.GMAIL_APP_PASSWORD) {
    return null;
  }

  if (emailAddress && env.GMAIL_APP_EMAIL.toLowerCase() !== emailAddress.toLowerCase()) {
    return null;
  }

  return {
    emailAddress: env.GMAIL_APP_EMAIL,
    password: env.GMAIL_APP_PASSWORD,
    host: env.GMAIL_IMAP_HOST,
    port: env.GMAIL_IMAP_PORT
  };
}

function isAppPasswordSettings(settings: unknown, emailAddress?: string | null) {
  const record = readSettingsRecord(settings);
  if (record.authType === "app_password") {
    return true;
  }

  return Boolean(getAppPasswordConfig(emailAddress));
}

function getOAuthClient() {
  if (!env.GMAIL_CLIENT_ID || !env.GMAIL_CLIENT_SECRET || !env.GMAIL_REDIRECT_URI) {
    throw new AppError("Gmail OAuth environment variables are not configured.", 500);
  }

  return new google.auth.OAuth2(
    env.GMAIL_CLIENT_ID,
    env.GMAIL_CLIENT_SECRET,
    env.GMAIL_REDIRECT_URI
  );
}

function readTokenSettings(settings: unknown): GmailTokenSettings {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    return {};
  }

  const record = settings as Record<string, unknown>;
  return {
    accessToken: typeof record.accessToken === "string" ? record.accessToken : undefined,
    refreshToken: typeof record.refreshToken === "string" ? record.refreshToken : undefined,
    expiryDate:
      typeof record.expiryDate === "number"
        ? record.expiryDate
        : typeof record.expiryDate === "string"
          ? Number(record.expiryDate)
          : undefined,
    tokenType: typeof record.tokenType === "string" ? record.tokenType : undefined,
    scope: typeof record.scope === "string" ? record.scope : undefined
  };
}

function buildStoredSettings(input: {
  existingSettings?: Record<string, unknown> | null;
  tokens: GmailTokenSettings;
  connectedEmail: string;
}) {
  return {
    ...(input.existingSettings ?? {}),
    authType: "oauth2",
    connectedEmail: input.connectedEmail,
    accessToken: input.tokens.accessToken,
    refreshToken: input.tokens.refreshToken,
    expiryDate: input.tokens.expiryDate,
    tokenType: input.tokens.tokenType,
    scope: input.tokens.scope,
    connectedAt: new Date().toISOString()
  };
}

function buildAppPasswordStoredSettings(input: {
  existingSettings?: Record<string, unknown> | null;
  connectedEmail: string;
}) {
  return {
    ...(input.existingSettings ?? {}),
    authType: "app_password",
    connectedEmail: input.connectedEmail,
    imapHost: env.GMAIL_IMAP_HOST,
    imapPort: env.GMAIL_IMAP_PORT,
    connectedAt:
      typeof input.existingSettings?.connectedAt === "string"
        ? input.existingSettings.connectedAt
        : new Date().toISOString()
  };
}

function buildRawDraftMessage(input: {
  to: string | string[];
  cc?: string[];
  subject: string;
  bodyText: string;
  inReplyTo?: string;
  references?: string[];
}) {
  const mime = [
    `To: ${Array.isArray(input.to) ? input.to.join(", ") : input.to}`,
    ...(input.cc && input.cc.length > 0 ? [`Cc: ${input.cc.join(", ")}`] : []),
    `Subject: ${input.subject}`,
    ...(input.inReplyTo ? [`In-Reply-To: ${input.inReplyTo}`] : []),
    ...(input.references && input.references.length > 0
      ? [`References: ${input.references.join(" ")}`]
      : []),
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 7bit",
    "",
    input.bodyText
  ].join("\r\n");

  return Buffer.from(mime, "utf8").toString("base64url");
}

async function extractAttachmentText(input: {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}) {
  if (input.buffer.length === 0) {
    return undefined;
  }

  if (input.mimeType.startsWith("text/")) {
    return normalizeWhitespace(input.buffer.toString("utf8"));
  }

  const supportedMime = supportedMimeTypes.includes(
    input.mimeType as (typeof supportedMimeTypes)[number]
  );
  const supportedExtension = [".pdf", ".docx", ".xlsx", ".csv", ".txt"].includes(
    path.extname(input.filename).toLowerCase()
  );

  if (!supportedMime && !supportedExtension) {
    return undefined;
  }

  try {
    const analysis = await analyzeDocumentBuffer({
      filename: input.filename,
      mimeType: input.mimeType,
      buffer: input.buffer
    });
    return analysis.text;
  } catch {
    return undefined;
  }
}

function stripUnsupportedDatabaseCharacters(input: string) {
  return input
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^\u0009\u000A\u000D\u0020-\u007E\u00A0-\u00FF]/gu, " ");
}

function sanitizePlainTextForDatabase(input?: string | null) {
  if (!input) {
    return undefined;
  }

  const cleaned = stripUnsupportedDatabaseCharacters(input);
  const normalized = normalizeWhitespace(cleaned);
  return normalized || undefined;
}

function sanitizeRichTextForDatabase(input?: string | null) {
  if (!input) {
    return undefined;
  }

  const cleaned = stripUnsupportedDatabaseCharacters(input).trim();
  return cleaned || undefined;
}

function sanitizeUnknownForDatabase(value: unknown): unknown {
  if (typeof value === "string") {
    return sanitizePlainTextForDatabase(value) ?? "";
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeUnknownForDatabase(item));
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, nestedValue]) => [key, sanitizeUnknownForDatabase(nestedValue)])
    );
  }

  return value;
}

function stableJson(value: unknown) {
  return JSON.stringify(value ?? null);
}

function normalizeStoredAttachmentSnapshot(input: {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  externalId?: string | null;
  checksum?: string | null;
  extractedText?: string | null;
  metadata?: unknown;
}) {
  return {
    filename: input.filename,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    externalId: input.externalId ?? null,
    checksum: input.checksum ?? null,
    extractedText: input.extractedText ?? null,
    metadata: input.metadata ?? null
  };
}

function normalizeIncomingAttachmentSnapshot(input: {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  externalId?: string;
  checksum?: string;
  extractedText?: string;
  metadata?: Record<string, unknown>;
}) {
  return {
    filename: input.filename,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    externalId: input.externalId ?? null,
    checksum: input.checksum ?? null,
    extractedText: input.extractedText ?? null,
    metadata: input.metadata ?? null
  };
}

function hasStoredMessageChanged(input: {
  existingMessage: Awaited<ReturnType<typeof getStoredEmailMessageForSync>>;
  incoming: {
    threadExternalId: string;
    subject?: string;
    snippet?: string;
    bodyText?: string;
    bodyHtml?: string;
    fromAddress: string;
    toAddresses: string[];
    ccAddresses: string[];
    labels: string[];
    metadata: Record<string, unknown>;
    normalizedSnapshot: Record<string, unknown>;
    receivedAt: Date;
    attachments: Array<{
      filename: string;
      mimeType: string;
      sizeBytes: number;
      externalId?: string;
      checksum?: string;
      extractedText?: string;
      metadata?: Record<string, unknown>;
    }>;
  };
}) {
  const existingMessage = input.existingMessage;
  if (!existingMessage) {
    return true;
  }

  const fieldChanged =
    existingMessage.threadExternalId !== input.incoming.threadExternalId ||
    existingMessage.subject !== input.incoming.subject ||
    existingMessage.snippet !== input.incoming.snippet ||
    existingMessage.bodyText !== input.incoming.bodyText ||
    existingMessage.bodyHtml !== input.incoming.bodyHtml ||
    existingMessage.fromAddress !== input.incoming.fromAddress ||
    existingMessage.receivedAt.getTime() !== input.incoming.receivedAt.getTime() ||
    stableJson(existingMessage.toAddresses) !== stableJson(input.incoming.toAddresses) ||
    stableJson(existingMessage.ccAddresses) !== stableJson(input.incoming.ccAddresses) ||
    stableJson(existingMessage.labels) !== stableJson(input.incoming.labels) ||
    stableJson(existingMessage.metadata) !== stableJson(input.incoming.metadata) ||
    stableJson(existingMessage.normalizedSnapshot) !== stableJson(input.incoming.normalizedSnapshot);

  if (fieldChanged) {
    return true;
  }

  const existingAttachments = existingMessage.attachments.map(normalizeStoredAttachmentSnapshot);
  const incomingAttachments = input.incoming.attachments.map(normalizeIncomingAttachmentSnapshot);

  return stableJson(existingAttachments) !== stableJson(incomingAttachments);
}

function sanitizeNormalizedMessage(message: NormalizedGmailMessage): NormalizedGmailMessage {
  return {
    ...message,
    threadExternalId: sanitizePlainTextForDatabase(message.threadExternalId) ?? message.threadExternalId,
    internetMessageId: sanitizePlainTextForDatabase(message.internetMessageId),
    subject: sanitizePlainTextForDatabase(message.subject),
    snippet: sanitizePlainTextForDatabase(message.snippet),
    bodyText: sanitizePlainTextForDatabase(message.bodyText),
    bodyHtml: sanitizeRichTextForDatabase(message.bodyHtml),
    fromAddress: sanitizePlainTextForDatabase(message.fromAddress) ?? message.fromAddress,
    toAddresses: message.toAddresses
      .map((email) => sanitizePlainTextForDatabase(email))
      .filter((email): email is string => Boolean(email)),
    ccAddresses: message.ccAddresses
      .map((email) => sanitizePlainTextForDatabase(email))
      .filter((email): email is string => Boolean(email)),
    labelIds: message.labelIds
      .map((label) => sanitizePlainTextForDatabase(label))
      .filter((label): label is string => Boolean(label)),
    attachments: message.attachments.map((attachment) => ({
      ...attachment,
      externalId: sanitizePlainTextForDatabase(attachment.externalId),
      filename: sanitizePlainTextForDatabase(attachment.filename) ?? attachment.filename,
      mimeType: sanitizePlainTextForDatabase(attachment.mimeType) ?? attachment.mimeType,
      extractedText: sanitizePlainTextForDatabase(attachment.extractedText),
      metadata: sanitizeUnknownForDatabase(attachment.metadata) as Record<string, unknown> | undefined
    }))
  };
}

function sanitizeMessageIdHeader(value?: string | null) {
  if (!value) {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed || undefined;
}

function dedupeEmails(values: Array<string | undefined | null>) {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const value of values) {
    if (!value) {
      continue;
    }

    const normalized = value.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) {
      continue;
    }

    seen.add(normalized);
    result.push(value.trim());
  }

  return result;
}

function extractEmailAddress(value?: string | null) {
  if (!value) {
    return undefined;
  }

  const match = value.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return match?.[0]?.toLowerCase();
}

function readSyncHistory(settings: Record<string, unknown>) {
  return Array.isArray(settings.syncHistory)
    ? (settings.syncHistory as Array<Record<string, unknown>>)
    : [];
}

function buildSyncTrackedSettings(input: {
  settings: Record<string, unknown>;
  status: "ACTIVE" | "NEEDS_REAUTH" | "DISCONNECTED" | "ERROR";
  outcome: "COMPLETED" | "FAILED" | "QUEUED";
  syncedCount?: number;
  failedCount?: number;
  error?: string;
  checkpoint?: Record<string, unknown>;
}) {
  const historyEntry = {
    at: new Date().toISOString(),
    outcome: input.outcome,
    status: input.status,
    syncedCount: input.syncedCount ?? 0,
    failedCount: input.failedCount ?? 0,
    error: input.error,
    checkpoint: input.checkpoint
  };

  return {
    ...input.settings,
    syncState: {
      outcome: input.outcome,
      status: input.status,
      syncedCount: input.syncedCount ?? 0,
      failedCount: input.failedCount ?? 0,
      error: input.error,
      checkpoint: input.checkpoint,
      updatedAt: new Date().toISOString()
    },
    syncHistory: [historyEntry, ...readSyncHistory(input.settings)].slice(0, 20)
  };
}

function classifyProfileStatus(error: unknown): "NEEDS_REAUTH" | "ERROR" {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (
    message.includes("auth") ||
    message.includes("login") ||
    message.includes("credential") ||
    message.includes("token") ||
    message.includes("invalid_grant") ||
    message.includes("reauth")
  ) {
    return "NEEDS_REAUTH";
  }

  return "ERROR";
}

export async function beginGmailOAuth(input: GmailConnectionIntent) {
  const client = getOAuthClient();
  const state = await createEmailOAuthState({
    userId: input.actorUserId,
    workspaceId: input.workspaceId,
    provider: EmailProvider.GMAIL,
    action: "connect",
    emailAddress: input.emailAddress,
    displayName: input.displayName
  });

  return {
    status: "oauth_required",
    provider: input.provider,
    authorizationUrl: client.generateAuthUrl({
      access_type: "offline",
      prompt: "consent",
      scope: [...gmailLeastPrivilegeScopes],
      state
    }),
    recommendedScopes: gmailLeastPrivilegeScopes
  };
}

export async function completeGmailOAuth(input: {
  actorUserId: string;
  code: string;
  state?: string | null;
}) {
  const client = getOAuthClient();
  const tokenResponse = await client.getToken(input.code);
  client.setCredentials(tokenResponse.tokens);

  const oauth2 = google.oauth2({
    version: "v2",
    auth: client
  });
  const userInfo = await oauth2.userinfo.get();

  const oauthState = await consumeEmailOAuthState({
    stateToken: input.state,
    userId: input.actorUserId,
    provider: EmailProvider.GMAIL,
    action: "connect"
  });

  const emailAddress = userInfo.data.email ?? oauthState.emailAddress;
  if (!emailAddress) {
    throw new AppError("Unable to determine Gmail account email address.", 400);
  }

  const tokens = tokenResponse.tokens;
  const settings = buildStoredSettings({
    tokens: {
      accessToken: tokens.access_token ?? undefined,
      refreshToken: tokens.refresh_token ?? undefined,
      expiryDate: tokens.expiry_date ?? undefined,
      tokenType: tokens.token_type ?? undefined,
      scope: tokens.scope ?? undefined
    },
    connectedEmail: emailAddress
  });

  const profile = await upsertEmailProfileConnection({
    workspaceId: oauthState.workspaceId,
    createdById: input.actorUserId,
    provider: "GMAIL",
    emailAddress,
    displayName: oauthState.displayName ?? userInfo.data.name ?? emailAddress,
    externalAccountId: userInfo.data.id ?? emailAddress,
    oauthScopes: (tokens.scope ?? "").split(/\s+/).filter(Boolean),
    settings,
    status: "ACTIVE"
  });

  return {
    status: "connected",
    profile
  };
}

export class GmailClient {
  private readonly gmail: gmail_v1.Gmail;

  constructor(private readonly authClient: InstanceType<typeof google.auth.OAuth2>) {
    this.gmail = google.gmail({
      version: "v1",
      auth: authClient
    });
  }

  async listRecentMessages(userId = "me", maxResults = 10) {
    const response = await this.gmail.users.messages.list({
      userId,
      maxResults,
      q: "in:inbox -in:chats"
    });

    return response.data.messages ?? [];
  }

  private async loadAttachmentData(input: {
    messageId: string;
    attachmentId: string;
    userId?: string;
  }) {
    const response = await this.gmail.users.messages.attachments.get({
      userId: input.userId ?? "me",
      messageId: input.messageId,
      id: input.attachmentId
    });

    return decodeBase64UrlBuffer(response.data.data);
  }

  private async extractAttachments(
    messageId: string,
    payload: gmail_v1.Schema$MessagePart | undefined
  ): Promise<NormalizedGmailAttachment[]> {
    const parts = flattenParts(payload);
    const fileParts = parts.filter((part) => part.filename && part.filename.trim().length > 0);

    return Promise.all(
      fileParts.map(async (part) => {
        const filename = part.filename ?? "attachment";
        const mimeType = normalizeAttachmentMimeType(filename, part.mimeType);
        const externalId = part.body?.attachmentId ?? part.partId ?? undefined;
        const contentBytes = part.body?.data
          ? decodeBase64UrlBuffer(part.body.data)
          : part.body?.attachmentId
            ? await this.loadAttachmentData({
                messageId,
                attachmentId: part.body.attachmentId
              })
            : Buffer.alloc(0);
        const extractedText = await extractAttachmentText({
          filename,
          mimeType,
          buffer: contentBytes
        });

        return {
          externalId,
          filename,
          mimeType,
          sizeBytes: contentBytes.byteLength || Number(part.body?.size ?? 0),
          contentBytes,
          extractedText,
          metadata: {
            partId: part.partId ?? undefined
          }
        };
      })
    );
  }

  async getNormalizedMessage(messageId: string, userId = "me"): Promise<NormalizedGmailMessage> {
    const response = await this.gmail.users.messages.get({
      userId,
      id: messageId,
      format: "full"
    });

    const message = response.data;
    const payload = message.payload;
    const bodies = extractMessageBody(payload);
    const attachments = await this.extractAttachments(message.id ?? messageId, payload);

    return {
      externalId: message.id ?? messageId,
      threadExternalId: message.threadId ?? messageId,
      internetMessageId: getHeaderValue(payload, "Message-ID") ?? undefined,
      subject: getHeaderValue(payload, "Subject") ?? undefined,
      snippet: message.snippet ?? undefined,
      bodyText: bodies.bodyText || undefined,
      bodyHtml: bodies.bodyHtml || undefined,
      fromAddress: getHeaderValue(payload, "From") ?? "",
      toAddresses: parseAddressHeader(getHeaderValue(payload, "To")),
      ccAddresses: parseAddressHeader(getHeaderValue(payload, "Cc")),
      labelIds: message.labelIds ?? [],
      receivedAt: new Date(Number(message.internalDate ?? Date.now())),
      attachments
    };
  }

  async ensureLabelId(labelName: string, userId = "me") {
    const labels = await this.gmail.users.labels.list({
      userId
    });
    const existing = labels.data.labels?.find((label) => label.name === labelName);
    if (existing?.id) {
      return existing.id;
    }

    const created = await this.gmail.users.labels.create({
      userId,
      requestBody: {
        name: labelName,
        labelListVisibility: "labelShow",
        messageListVisibility: "show"
      }
    });

    if (!created.data.id) {
      throw new AppError(`Unable to create Gmail label "${labelName}".`, 500);
    }

    return created.data.id;
  }

  private async resolveLabelId(labelName: string, userId = "me") {
    const normalized = labelName.trim();
    if (!normalized) {
      return null;
    }

    const labels = await this.gmail.users.labels.list({
      userId
    });
    const existing = labels.data.labels?.find(
      (label) => label.id === normalized || label.name === normalized
    );

    if (existing?.id) {
      return existing.id;
    }

    const systemLabel = normalized.toUpperCase();
    if (/^[A-Z_]+$/.test(systemLabel)) {
      return systemLabel;
    }

    return null;
  }

  async modifyLabels(input: {
    messageId: string;
    addLabelNames?: string[];
    removeLabelNames?: string[];
    userId?: string;
  }) {
    const userId = input.userId ?? "me";
    const addLabelIds = await Promise.all(
      (input.addLabelNames ?? []).filter(Boolean).map((labelName) => this.ensureLabelId(labelName, userId))
    );
    const removeLabelIds = (
      await Promise.all(
        (input.removeLabelNames ?? [])
          .filter(Boolean)
          .map((labelName) => this.resolveLabelId(labelName, userId))
      )
    ).filter((labelId): labelId is string => Boolean(labelId));

    await this.gmail.users.messages.modify({
      userId,
      id: input.messageId,
      requestBody: {
        addLabelIds,
        removeLabelIds
      }
    });

    return {
      added: addLabelIds,
      removed: removeLabelIds
    };
  }

  async applyLabel(input: {
    messageId: string;
    labelName: string;
    userId?: string;
  }) {
    const result = await this.modifyLabels({
      messageId: input.messageId,
      addLabelNames: [input.labelName],
      userId: input.userId
    });

    return {
      labelId: result.added[0] ?? input.labelName,
      labelName: input.labelName
    };
  }

  async removeLabel(input: {
    messageId: string;
    labelName: string;
    userId?: string;
  }) {
    const result = await this.modifyLabels({
      messageId: input.messageId,
      removeLabelNames: [input.labelName],
      userId: input.userId
    });

    return {
      labelId: result.removed[0] ?? input.labelName,
      labelName: input.labelName
    };
  }

  async markReadState(input: {
    messageId: string;
    unread: boolean;
    userId?: string;
  }) {
    await this.modifyLabels({
      messageId: input.messageId,
      addLabelNames: input.unread ? ["UNREAD"] : [],
      removeLabelNames: input.unread ? [] : ["UNREAD"],
      userId: input.userId
    });

    return {
      unread: input.unread
    };
  }

  async archiveMessage(input: {
    messageId: string;
    userId?: string;
  }) {
    await this.modifyLabels({
      messageId: input.messageId,
      removeLabelNames: ["INBOX"],
      userId: input.userId
    });

    return {
      archived: true
    };
  }

  async createDraft(input: {
    to: string | string[];
    cc?: string[];
    subject: string;
    bodyText: string;
    threadId?: string;
    inReplyTo?: string;
    references?: string[];
    userId?: string;
  }) {
    const draft = await this.gmail.users.drafts.create({
      userId: input.userId ?? "me",
      requestBody: {
        message: {
          threadId: input.threadId,
          raw: buildRawDraftMessage({
            to: input.to,
            cc: input.cc,
            subject: input.subject,
            bodyText: input.bodyText,
            inReplyTo: sanitizeMessageIdHeader(input.inReplyTo),
            references: input.references?.map((item) => sanitizeMessageIdHeader(item)).filter((item): item is string => Boolean(item))
          })
        }
      }
    });

    return {
      draftId: draft.data.id ?? "",
      messageId: draft.data.message?.id ?? ""
    };
  }

  async sendMessage(input: {
    to: string | string[];
    cc?: string[];
    subject: string;
    bodyText: string;
    threadId?: string;
    inReplyTo?: string;
    references?: string[];
    userId?: string;
  }): Promise<{ messageId: string; threadId: string }> {
    const response = await this.gmail.users.messages.send({
      userId: input.userId ?? "me",
      requestBody: {
        threadId: input.threadId,
        raw: buildRawDraftMessage({
          to: input.to,
          cc: input.cc,
          subject: input.subject,
          bodyText: input.bodyText,
          inReplyTo: sanitizeMessageIdHeader(input.inReplyTo),
          references: input.references
            ?.map((item) => sanitizeMessageIdHeader(item))
            .filter((item): item is string => Boolean(item))
        })
      }
    });

    return {
      messageId: response.data.id ?? "",
      threadId: response.data.threadId ?? input.threadId ?? ""
    };
  }
}

export class GmailImapClient {
  private readonly client: ImapFlow;

  constructor(private readonly config: AppPasswordConfig) {
    this.client = new ImapFlow({
      host: config.host,
      port: config.port,
      secure: true,
      logger: false,
      emitLogs: false,
      auth: {
        user: config.emailAddress,
        pass: config.password
      }
    });
  }

  async connect() {
    await this.client.connect();
  }

  async close() {
    try {
      await this.client.logout();
    } catch {
      this.client.close();
    }
  }

  async listRecentMessages(maxResults = 10) {
    const lock = await this.client.getMailboxLock("INBOX");

    try {
      const mailbox = this.client.mailbox;
      const total = mailbox ? mailbox.exists : 0;
      if (!total) {
        return [];
      }

      const start = Math.max(total - maxResults + 1, 1);
      const refs: Array<{ id: string }> = [];

      for await (const message of this.client.fetch(`${start}:${total}`, { uid: true })) {
        refs.push({
          id: String(message.uid)
        });
      }

      return refs.reverse();
    } finally {
      lock.release();
    }
  }

  async getNormalizedMessage(messageId: string): Promise<NormalizedGmailMessage> {
    const uid = Number(messageId);
    if (!Number.isFinite(uid)) {
      throw new AppError("Invalid IMAP message UID.", 400);
    }

    const lock = await this.client.getMailboxLock("INBOX");

    try {
      const message = await this.client.fetchOne(
        String(uid),
        {
          uid: true,
          source: true,
          internalDate: true,
          labels: true,
          envelope: true
        },
        {
          uid: true
        }
      );

      if (!message || !("source" in message) || !message.source) {
        throw new AppError("Unable to fetch message source from Gmail IMAP.", 502);
      }

      const messageRecord = message as {
        uid?: number;
        source: Buffer;
        internalDate?: Date | string | number;
        labels?: Set<string>;
        envelope?: {
          subject?: string;
          from?: Array<{ address?: string | null }>;
          to?: Array<{ address?: string | null }>;
          cc?: Array<{ address?: string | null }>;
        };
      };
      const parsed = await parseRawEmailMessage(messageRecord.source);
      const attachments = await Promise.all(
        (parsed.attachments ?? []).map(async (attachment: {
          filename?: string | null;
          contentType?: string | null;
          content: Buffer;
          checksum?: string | null;
          cid?: string | null;
          size?: number | null;
          contentDisposition?: string | null;
        }) => {
          const filename = attachment.filename ?? "attachment";
          const mimeType = normalizeAttachmentMimeType(filename, attachment.contentType);
          const extractedText = await extractAttachmentText({
            filename,
            mimeType,
            buffer: attachment.content
          });

          return {
            externalId: attachment.checksum || attachment.cid || undefined,
            filename,
            mimeType,
            sizeBytes: attachment.size ?? attachment.content.length,
            contentBytes: attachment.content,
            extractedText,
            metadata: {
              contentDisposition: attachment.contentDisposition,
              contentId: attachment.cid ?? undefined
            }
          };
        })
      );

      const html =
        typeof parsed.html === "string"
          ? parsed.html
          : parsed.html
            ? parsed.html.toString()
            : undefined;

      return {
        externalId: String(messageRecord.uid ?? uid),
        threadExternalId: String(messageRecord.uid ?? uid),
        internetMessageId: parsed.messageId ?? undefined,
        subject: parsed.subject ?? messageRecord.envelope?.subject ?? undefined,
        snippet: normalizeWhitespace((parsed.text ?? "").slice(0, 280)) || undefined,
        bodyText: normalizeWhitespace(parsed.text ?? "") || undefined,
        bodyHtml: html,
        fromAddress:
          parsed.from?.value?.[0]?.address ??
          messageRecord.envelope?.from?.[0]?.address ??
          this.config.emailAddress,
        toAddresses:
          parsed.to?.value?.map((entry: { address?: string | null }) => entry.address).filter(Boolean) ??
          messageRecord.envelope?.to?.map((entry) => entry.address).filter(Boolean) ??
          [],
        ccAddresses:
          parsed.cc?.value?.map((entry: { address?: string | null }) => entry.address).filter(Boolean) ??
          messageRecord.envelope?.cc?.map((entry) => entry.address).filter(Boolean) ??
          [],
        labelIds: Array.from(messageRecord.labels ?? []),
        receivedAt:
          parsed.date ??
          (messageRecord.internalDate ? new Date(messageRecord.internalDate) : new Date()),
        attachments
      };
    } finally {
      lock.release();
    }
  }

  async applyLabel(input: {
    messageId: string;
    labelName: string;
  }) {
    const uid = Number(input.messageId);
    if (!Number.isFinite(uid)) {
      throw new AppError("Invalid IMAP message UID.", 400);
    }

    const lock = await this.client.getMailboxLock("INBOX");

    try {
      await this.client.mailboxCreate(input.labelName).catch(() => null);
      await this.client.messageFlagsAdd(String(uid), [input.labelName], {
        uid: true,
        useLabels: true
      });

      return {
        labelId: input.labelName,
        labelName: input.labelName
      };
    } finally {
      lock.release();
    }
  }

  async removeLabel(input: {
    messageId: string;
    labelName: string;
  }) {
    const uid = Number(input.messageId);
    if (!Number.isFinite(uid)) {
      throw new AppError("Invalid IMAP message UID.", 400);
    }

    const lock = await this.client.getMailboxLock("INBOX");

    try {
      await this.client.messageFlagsRemove(String(uid), [input.labelName], {
        uid: true,
        useLabels: true
      });

      return {
        labelId: input.labelName,
        labelName: input.labelName
      };
    } finally {
      lock.release();
    }
  }

  async markReadState(input: {
    messageId: string;
    unread: boolean;
  }) {
    const uid = Number(input.messageId);
    if (!Number.isFinite(uid)) {
      throw new AppError("Invalid IMAP message UID.", 400);
    }

    const lock = await this.client.getMailboxLock("INBOX");

    try {
      if (input.unread) {
        await this.client.messageFlagsRemove(String(uid), ["\\Seen"], {
          uid: true
        });
      } else {
        await this.client.messageFlagsAdd(String(uid), ["\\Seen"], {
          uid: true
        });
      }

      return {
        unread: input.unread
      };
    } finally {
      lock.release();
    }
  }

  async archiveMessage(input: {
    messageId: string;
  }) {
    const uid = Number(input.messageId);
    if (!Number.isFinite(uid)) {
      throw new AppError("Invalid IMAP message UID.", 400);
    }

    const lock = await this.client.getMailboxLock("INBOX");

    try {
      const allMailboxes = ["[Gmail]/All Mail", "[Google Mail]/All Mail", "All Mail"];
      for (const mailbox of allMailboxes) {
        try {
          const result = await this.client.messageMove(String(uid), mailbox, { uid: true });
          if (result !== false) {
            return {
              archived: true,
              destination: mailbox
            };
          }
        } catch {
          continue;
        }
      }

      throw new AppError("Unable to archive message through Gmail IMAP.", 502);
    } finally {
      lock.release();
    }
  }

  async createDraft(input: {
    to: string | string[];
    cc?: string[];
    subject: string;
    bodyText: string;
    threadId?: string;
    inReplyTo?: string;
    references?: string[];
  }) {
    const raw = Buffer.from(
      buildRawDraftMessage({
        to: input.to,
        cc: input.cc,
        subject: input.subject,
        bodyText: input.bodyText,
        inReplyTo: sanitizeMessageIdHeader(input.inReplyTo),
        references: input.references?.map((item) => sanitizeMessageIdHeader(item)).filter((item): item is string => Boolean(item))
      }),
      "utf8"
    );

    const draftMailboxes = ["[Gmail]/Drafts", "[Google Mail]/Drafts", "Drafts"];
    for (const mailbox of draftMailboxes) {
      try {
        const result = await this.client.append(mailbox, raw, ["\\Draft"], new Date());
        const appendResult = result as { uid?: number } | false;
        return {
          draftId: appendResult && appendResult.uid ? `${mailbox}:${appendResult.uid}` : mailbox,
          messageId: appendResult && appendResult.uid ? String(appendResult.uid) : ""
        };
      } catch {
        continue;
      }
    }

    throw new AppError("Unable to create Gmail draft through IMAP.", 502);
  }

  async sendMessage(_input: {
    to: string | string[];
    cc?: string[];
    subject: string;
    bodyText: string;
    threadId?: string;
    inReplyTo?: string;
    references?: string[];
  }): Promise<{ messageId: string; threadId: string }> {
    throw new AppError("Direct Gmail sending is not available for app-password connections.", 501);
  }
}

type AuthorizedProfileClient =
  | {
      mode: "oauth";
      profile: Awaited<ReturnType<typeof getEmailProfileById>>;
      client: GmailClient;
      authClient: InstanceType<typeof google.auth.OAuth2>;
    }
  | {
      mode: "app_password";
      profile: Awaited<ReturnType<typeof getEmailProfileById>>;
      client: GmailImapClient;
    };

type GmailMutationClient = GmailClient | GmailImapClient;

async function getAuthorizedProfileClient(
  profileId: string,
  workspaceId: string
): Promise<AuthorizedProfileClient> {
  const profile = await getEmailProfileById(profileId, workspaceId);
  if (profile.provider !== "GMAIL") {
    throw new AppError("Selected email profile is not a Gmail account.", 400);
  }

  if (isAppPasswordSettings(profile.settings, profile.emailAddress)) {
    const config = getAppPasswordConfig(profile.emailAddress);
    if (!config) {
      throw new AppError("Gmail app-password configuration is missing.", 500);
    }

    return {
      mode: "app_password",
      profile,
      client: new GmailImapClient(config)
    };
  }

  const tokenSettings = readTokenSettings(profile.settings);
  if (!tokenSettings.refreshToken && !tokenSettings.accessToken) {
    throw new AppError("Gmail account is connected without usable OAuth credentials.", 400);
  }

  const authClient = getOAuthClient();
  authClient.setCredentials({
    access_token: tokenSettings.accessToken,
    refresh_token: tokenSettings.refreshToken,
    expiry_date: tokenSettings.expiryDate,
    token_type: tokenSettings.tokenType,
    scope: tokenSettings.scope
  });

  return {
    profile,
    mode: "oauth",
    client: new GmailClient(authClient),
    authClient
  };
}

async function runProfileMutation<T>(input: {
  profileId: string;
  workspaceId: string;
  operation: string;
  targetRef: string;
  execute: (client: GmailMutationClient, authorizedClient: AuthorizedProfileClient) => Promise<T>;
  retries?: number;
}) {
  const retries = input.retries ?? 2;
  const authorizedClient = await getAuthorizedProfileClient(input.profileId, input.workspaceId);

  if (authorizedClient.mode === "app_password") {
    await authorizedClient.client.connect();
  }

  try {
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        const result = await input.execute(authorizedClient.client, authorizedClient);
        logger.info(
          {
            gmailOperation: input.operation,
            workspaceId: input.workspaceId,
            profileId: input.profileId,
            targetRef: input.targetRef,
            attempt
          },
          `Gmail ${input.operation} succeeded.`
        );
        return result;
      } catch (error) {
        const isLastAttempt = attempt === retries;
        logger.warn(
          {
            gmailOperation: input.operation,
            workspaceId: input.workspaceId,
            profileId: input.profileId,
            targetRef: input.targetRef,
            attempt,
            err: error
          },
          `Gmail ${input.operation} failed.`
        );

        if (isLastAttempt) {
          throw error;
        }

        await sleep((attempt + 1) * 400);
      }
    }

    throw new AppError(`Gmail ${input.operation} exhausted its retry budget.`, 502);
  } finally {
    if (authorizedClient.mode === "app_password") {
      await authorizedClient.client.close();
    }
  }
}

export async function syncEmailProfile(profileId: string, workspaceId: string) {
  if (!profileId || !workspaceId) {
    throw new AppError("Profile sync requires a valid profile and workspace.", 400);
  }

  const baseProfile = await getEmailProfileById(profileId, workspaceId);
  try {
    const authorizedClient = await getAuthorizedProfileClient(profileId, workspaceId);
    const { profile } = authorizedClient;
    const isImapClient = authorizedClient.mode === "app_password";

    if (isImapClient) {
      await authorizedClient.client.connect();
    }

    const recentMessages = isImapClient
      ? await authorizedClient.client.listRecentMessages(10)
      : await authorizedClient.client.listRecentMessages("me", 10);
    const redisAvailable = await isRedisAvailable();
    const processedMessages: Array<{
      externalId: string;
      subject?: string;
      status: "SYNCED" | "FAILED";
      error?: string;
    }> = [];

    for (const messageRef of recentMessages) {
      if (!messageRef.id) {
        continue;
      }

      try {
        const message = sanitizeNormalizedMessage(
          await authorizedClient.client.getNormalizedMessage(messageRef.id)
        );
        const preparedAttachments = message.attachments.map((attachment) => ({
          filename: attachment.filename,
          mimeType: attachment.mimeType,
          sizeBytes: attachment.sizeBytes,
          externalId: attachment.externalId,
          checksum: attachment.contentBytes ? sha256(attachment.contentBytes) : undefined,
          extractedText: attachment.extractedText,
          metadata: attachment.metadata
        }));
        const preparedMetadata = sanitizeUnknownForDatabase({
          provider: "gmail",
          internetMessageId: message.internetMessageId
        }) as Record<string, unknown>;
        const preparedNormalizedSnapshot = sanitizeUnknownForDatabase({
          subject: message.subject,
          snippet: message.snippet,
          attachmentCount: message.attachments.length
        }) as Record<string, unknown>;
        const existingMessage = await getStoredEmailMessageForSync({
          emailProfileId: profile.id,
          externalId: message.externalId
        });
        const messageChanged = hasStoredMessageChanged({
          existingMessage,
          incoming: {
            threadExternalId: message.threadExternalId,
            subject: message.subject,
            snippet: message.snippet,
            bodyText: message.bodyText,
            bodyHtml: message.bodyHtml,
            fromAddress: message.fromAddress,
            toAddresses: message.toAddresses,
            ccAddresses: message.ccAddresses,
            labels: message.labelIds,
            metadata: preparedMetadata,
            normalizedSnapshot: preparedNormalizedSnapshot,
            receivedAt: message.receivedAt,
            attachments: preparedAttachments
          }
        });
        const needsProcessing =
          messageChanged ||
          !existingMessage ||
          existingMessage.processingState === "NEW" ||
          existingMessage.processingState === "FAILED";

        if (!needsProcessing) {
          processedMessages.push({
            externalId: message.externalId,
            subject: message.subject,
            status: "SYNCED"
          });
          continue;
        }

        const storedMessage = await upsertEmailMessage({
          workspaceId,
          emailProfileId: profile.id,
          externalId: message.externalId,
          threadExternalId: message.threadExternalId,
          subject: message.subject,
          snippet: message.snippet,
          bodyText: message.bodyText,
          bodyHtml: message.bodyHtml,
          fromAddress: message.fromAddress,
          toAddresses: message.toAddresses,
          ccAddresses: message.ccAddresses,
          labels: message.labelIds,
          metadata: preparedMetadata,
          normalizedSnapshot: preparedNormalizedSnapshot,
          receivedAt: message.receivedAt
        });

        await replaceEmailAttachments({
          emailMessageId: storedMessage.id,
          attachments: preparedAttachments
        });

        await updateEmailMessageProcessingState({
          workspaceId,
          emailMessageId: storedMessage.id,
          processingState: "QUEUED"
        });

        if (redisAvailable) {
          await enqueueEmailProcessingJob({
            workspaceId,
            emailProfileId: profile.id,
            emailMessageId: storedMessage.id,
            mode: "LIVE",
            dryRun: false,
            triggeredBy: "SYSTEM"
          });
        } else {
          await processEmailMessageJob({
            workspaceId,
            emailProfileId: profile.id,
            emailMessageId: storedMessage.id,
            mode: "LIVE",
            dryRun: false,
            triggeredBy: "SYSTEM"
          });
        }

        processedMessages.push({
          externalId: message.externalId,
          subject: message.subject,
          status: "SYNCED"
        });
      } catch (error) {
        processedMessages.push({
          externalId: messageRef.id,
          status: "FAILED",
          error: error instanceof Error ? error.message : "Unknown Gmail sync failure."
        });
      }
    }

    if (isImapClient) {
      await authorizedClient.client.close();
    }
    const syncedCount = processedMessages.filter((item) => item.status === "SYNCED").length;
    const failedCount = processedMessages.filter((item) => item.status === "FAILED").length;
    const latestSuccess = processedMessages.find((item) => item.status === "SYNCED");
    const checkpoint = {
      syncedAt: new Date().toISOString(),
      latestMessageExternalId: latestSuccess?.externalId,
      syncedCount,
      failedCount
    };

    const baseSettings =
      authorizedClient.mode === "oauth"
        ? buildStoredSettings({
            existingSettings: readSettingsRecord(profile.settings),
            tokens: {
              accessToken: authorizedClient.authClient.credentials.access_token ?? undefined,
              refreshToken:
                authorizedClient.authClient.credentials.refresh_token ??
                readTokenSettings(profile.settings).refreshToken,
              expiryDate: authorizedClient.authClient.credentials.expiry_date ?? undefined,
              tokenType: authorizedClient.authClient.credentials.token_type ?? undefined,
              scope:
                typeof authorizedClient.authClient.credentials.scope === "string"
                  ? authorizedClient.authClient.credentials.scope
                  : readTokenSettings(profile.settings).scope
            },
            connectedEmail: profile.emailAddress
          })
        : buildAppPasswordStoredSettings({
            existingSettings: readSettingsRecord(profile.settings),
            connectedEmail: profile.emailAddress
          });

    await updateEmailProfileSync({
      profileId: profile.id,
      workspaceId,
      syncCursor: checkpoint.syncedAt,
      lastSyncedAt: new Date(),
      status: failedCount > 0 && syncedCount === 0 ? "ERROR" : "ACTIVE",
      settings: buildSyncTrackedSettings({
        settings: baseSettings,
        status: failedCount > 0 && syncedCount === 0 ? "ERROR" : "ACTIVE",
        outcome: failedCount > 0 && syncedCount === 0 ? "FAILED" : "COMPLETED",
        syncedCount,
        failedCount,
        error:
          failedCount > 0
            ? processedMessages.find((item) => item.status === "FAILED")?.error
            : undefined,
        checkpoint
      })
    });

    return {
      status: "completed",
      profileId: profile.id,
      workspaceId,
      syncedCount,
      failedCount,
      messages: processedMessages
    };
  } catch (error) {
    const baseSettings =
      isAppPasswordSettings(baseProfile.settings, baseProfile.emailAddress)
        ? buildAppPasswordStoredSettings({
            existingSettings: readSettingsRecord(baseProfile.settings),
            connectedEmail: baseProfile.emailAddress
          })
        : buildStoredSettings({
            existingSettings: readSettingsRecord(baseProfile.settings),
            tokens: readTokenSettings(baseProfile.settings),
            connectedEmail: baseProfile.emailAddress
          });

    await updateEmailProfileSync({
      profileId: baseProfile.id,
      workspaceId,
      status: classifyProfileStatus(error),
      settings: buildSyncTrackedSettings({
        settings: baseSettings,
        status: classifyProfileStatus(error),
        outcome: "FAILED",
        syncedCount: 0,
        failedCount: 0,
        error: error instanceof Error ? error.message : "Unknown sync error."
      })
    });

    throw error;
  }
}

export async function markEmailProfileSyncQueued(profileId: string, workspaceId: string) {
  const profile = await getEmailProfileById(profileId, workspaceId);
  const baseSettings =
    isAppPasswordSettings(profile.settings, profile.emailAddress)
      ? buildAppPasswordStoredSettings({
          existingSettings: readSettingsRecord(profile.settings),
          connectedEmail: profile.emailAddress
        })
      : buildStoredSettings({
          existingSettings: readSettingsRecord(profile.settings),
          tokens: readTokenSettings(profile.settings),
          connectedEmail: profile.emailAddress
        });

  await updateEmailProfileSync({
    profileId: profile.id,
    workspaceId,
    status: profile.status,
    settings: buildSyncTrackedSettings({
      settings: baseSettings,
      status: profile.status,
      outcome: "QUEUED",
      syncedCount: 0,
      failedCount: 0
    })
  });
}

export async function applyGmailLabelForProfile(input: {
  profileId: string;
  workspaceId: string;
  messageExternalId: string;
  labelName: string;
}) {
  return runProfileMutation({
    profileId: input.profileId,
    workspaceId: input.workspaceId,
    operation: "apply-label",
    targetRef: input.messageExternalId,
    execute: (client) =>
      client.applyLabel({
      messageId: input.messageExternalId,
      labelName: input.labelName
      })
  });
}

export async function removeGmailLabelForProfile(input: {
  profileId: string;
  workspaceId: string;
  messageExternalId: string;
  labelName: string;
}) {
  return runProfileMutation({
    profileId: input.profileId,
    workspaceId: input.workspaceId,
    operation: "remove-label",
    targetRef: input.messageExternalId,
    execute: (client) =>
      client.removeLabel({
      messageId: input.messageExternalId,
      labelName: input.labelName
      })
  });
}

export async function updateGmailReadStateForProfile(input: {
  profileId: string;
  workspaceId: string;
  messageExternalId: string;
  unread: boolean;
}) {
  return runProfileMutation({
    profileId: input.profileId,
    workspaceId: input.workspaceId,
    operation: input.unread ? "mark-unread" : "mark-read",
    targetRef: input.messageExternalId,
    execute: (client) =>
      client.markReadState({
      messageId: input.messageExternalId,
      unread: input.unread
      })
  });
}

export async function archiveGmailMessageForProfile(input: {
  profileId: string;
  workspaceId: string;
  messageExternalId: string;
}) {
  return runProfileMutation({
    profileId: input.profileId,
    workspaceId: input.workspaceId,
    operation: "archive",
    targetRef: input.messageExternalId,
    execute: (client) =>
      client.archiveMessage({
      messageId: input.messageExternalId
      })
  });
}

export async function createGmailDraftForProfile(input: {
  profileId: string;
  workspaceId: string;
  to: string | string[];
  cc?: string[];
  subject: string;
  bodyText: string;
  threadId?: string;
  inReplyTo?: string;
  references?: string[];
}) {
  return runProfileMutation({
    profileId: input.profileId,
    workspaceId: input.workspaceId,
    operation: "create-draft",
    targetRef: Array.isArray(input.to) ? input.to.join(",") : input.to,
    execute: (client) =>
      client.createDraft({
      to: input.to,
      cc: input.cc,
      subject: input.subject,
      bodyText: input.bodyText,
      threadId: input.threadId,
      inReplyTo: input.inReplyTo,
      references: input.references
      })
  });
}

export async function sendGmailMessageForProfile(input: {
  profileId: string;
  workspaceId: string;
  to: string | string[];
  cc?: string[];
  subject: string;
  bodyText: string;
  threadId?: string;
  inReplyTo?: string;
  references?: string[];
}): Promise<{ messageId: string; threadId: string }> {
  return runProfileMutation({
    profileId: input.profileId,
    workspaceId: input.workspaceId,
    operation: "send-message",
    targetRef: Array.isArray(input.to) ? input.to.join(",") : input.to,
    execute: (client) =>
      client.sendMessage({
        to: input.to,
        cc: input.cc,
        subject: input.subject,
        bodyText: input.bodyText,
        threadId: input.threadId,
        inReplyTo: input.inReplyTo,
        references: input.references
      })
  });
}
