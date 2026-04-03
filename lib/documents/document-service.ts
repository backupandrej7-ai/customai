import { z } from "zod";
import { documentSearchSchema, uploadDocumentSchema } from "@/lib/api/contracts";
import { processDocumentIngestionJob } from "@/lib/documents/document-ingestion-service";
import {
  createDocumentRecord,
  getDocumentById,
  listWorkspaceDocuments,
  searchKnowledgeBase
} from "@/lib/documents/document-repository";
import { analyzeDocumentBuffer } from "@/lib/documents/document-intelligence-service";
import { resolveSafeUploadExtension, validateUploadPolicy } from "@/lib/documents/file-policy";
import { createWorkspaceStorageTarget, writeWorkspaceFile } from "@/lib/storage/local-storage";
import {
  enqueueDocumentIngestionJob,
  isRedisAvailable
} from "@/lib/queue/supreme-ai-queue";
import { decodeBase64Content } from "@/lib/utils/attachments";
import { sha256 } from "@/lib/utils/hash";
import { AppError } from "@/lib/errors";

type UploadDocumentInput = z.infer<typeof uploadDocumentSchema>;
type SearchDocumentsInput = z.infer<typeof documentSearchSchema>;

export async function listDocuments(workspaceId: string) {
  return listWorkspaceDocuments(workspaceId);
}

export async function registerDocumentUpload(input: UploadDocumentInput, actorUserId: string) {
  validateUploadPolicy(input.filename, input.mimeType, input.sizeBytes);
  const storageExtension = resolveSafeUploadExtension(input.filename, input.mimeType);

  const buffer = decodeBase64Content(input.contentBase64);
  const stored = buffer
    ? await writeWorkspaceFile(input.workspaceId, storageExtension, buffer)
    : input.storageKey
      ? {
          relativePath: input.storageKey
        }
      : createWorkspaceStorageTarget(input.workspaceId, storageExtension);
  const record = await createDocumentRecord({
    workspaceId: input.workspaceId,
    uploadedById: actorUserId,
    title: input.title,
    filename: input.filename,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    storageKey: stored.relativePath,
    checksum: buffer ? sha256(buffer) : undefined,
    metadata: input.metadata
  });

  if (!buffer && !input.storageKey) {
    return record;
  }

  const redisAvailable = await isRedisAvailable();

  if (redisAvailable) {
    await enqueueDocumentIngestionJob({
      documentId: record.id,
      workspaceId: input.workspaceId
    });

    return {
      ...record,
      processingStatus: "PENDING",
      storagePath: stored.relativePath,
      queued: true
    };
  }

  await processDocumentIngestionJob({
    documentId: record.id,
    workspaceId: input.workspaceId
  });

  const processed = await getDocumentById(record.id);

  return {
    ...processed,
    storagePath: processed.storageKey
  };
}

export async function searchDocuments(input: SearchDocumentsInput) {
  return searchKnowledgeBase({
    workspaceId: input.workspaceId,
    query: input.query,
    limit: input.limit,
    mimeTypes: input.filters?.mimeTypes,
    sourceTypes: input.filters?.sourceTypes
  });
}

export async function parseAttachmentForSimulation(input: {
  filename: string;
  mimeType: string;
  contentBase64?: string;
  extractedText?: string;
}) {
  if (input.extractedText) {
    return {
      text: input.extractedText,
      extractedFacts: {}
    };
  }

  const buffer = decodeBase64Content(input.contentBase64);
  if (!buffer) {
    throw new AppError("Attachment simulation requires either contentBase64 or extractedText.", 400, {
      filename: input.filename
    });
  }

  const analysis = await analyzeDocumentBuffer({
    filename: input.filename,
    mimeType: input.mimeType,
    buffer
  });

  return {
    text: analysis.text,
    extractedFacts: analysis.extractedFacts
  };
}
